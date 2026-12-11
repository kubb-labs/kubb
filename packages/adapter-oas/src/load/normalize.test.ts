import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as jsYaml from 'js-yaml'
import { describe, expect, it, vi } from 'vitest'
import { createHarness, type Diagnostic, Diagnostics } from '@kubb/kit'
import { assertDocument, bundleDocument, getBaseUri, parseFromConfig, validateDocument, validateDocumentInWorker } from './normalize.ts'
import type { Document, SchemaObject } from '../types.ts'

// Records each result a validation worker posts, so a test can tell the worker from the in-place fallback.
const workerSpy = vi.hoisted(() => vi.fn())

vi.mock('node:worker_threads', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:worker_threads')>()
  return {
    ...actual,
    Worker: function (...args: ConstructorParameters<typeof actual.Worker>) {
      const worker = new actual.Worker(...args)
      worker.once('message', workerSpy)
      return worker
    },
  }
})

const __dirname = path.dirname(fileURLToPath(import.meta.url))

vi.mock('js-yaml', async (importOriginal) => {
  const actual = await importOriginal<typeof import('js-yaml')>()
  return { ...actual, parseEvents: vi.fn(actual.parseEvents) }
})

const petSchema: Document = {
  openapi: '3.0.3',
  info: { title: 'Pets API', version: '1.0.0' },
  paths: {},
  components: {
    schemas: {
      Pet: { type: 'object', properties: { name: { type: 'string' } } },
    },
  },
} as Document

describe('parseFromConfig', () => {
  it('bundles the external refs of inline data from root and lists the files it read', async () => {
    const mocks = path.resolve(__dirname, '../../mocks')
    const data = jsYaml.load(await readFile(path.join(mocks, 'withExternalFileRef.yaml'), 'utf8'))
    const sources: Array<string> = []
    const doc = await parseFromConfig({ type: 'data', data, root: mocks }, sources)

    expect(doc.components?.schemas?.['Pet']).toMatchObject({ type: 'object', properties: { name: { type: 'string' } } })
    expect(sources).toStrictEqual([path.join(mocks, 'external/pet.yaml')])
  })

  it('resolves a $ref to an $id URL without fetching it, also with a root', async () => {
    const sources: Array<string> = []
    const data = {
      openapi: '3.1.0',
      info: { title: 't', version: '1.0.0' },
      paths: {},
      components: { schemas: { Owner: { $id: 'https://example.com/owner', type: 'object' }, Home: { $ref: 'https://example.com/owner' } } },
    }
    const doc = await parseFromConfig({ type: 'data', data, root: path.resolve(__dirname, '../../mocks') }, sources)

    expect(doc.components?.schemas?.['Home']).toStrictEqual({ $ref: '#/components/schemas/Owner' })
    expect(sources).toStrictEqual([])
  })

  it('upgrades an unquoted `swagger: 2.0` instead of dropping its definitions', async () => {
    const doc = await parseFromConfig({
      type: 'data',
      data: 'swagger: 2.0\ninfo: { title: t, version: 1.0.0 }\npaths: {}\ndefinitions:\n  Pet:\n    properties:\n      name: { type: string }\n',
    })

    expect(doc.openapi).toMatch(/^3\.1/)
    expect(doc.components?.schemas).toHaveProperty('Pet')
  })

  it('resolves a Swagger 2.0 ref into a response schema after the upgrade', async () => {
    const doc = await parseFromConfig({
      type: 'data',
      data: [
        "swagger: '2.0'",
        'info: { title: t, version: 1.0.0 }',
        'paths:',
        '  /x:',
        '    get:',
        '      responses:',
        "        '200':",
        '          description: ok',
        '          schema:',
        '            type: object',
        '            properties:',
        '              first: { type: string }',
        "              second: { $ref: '#/paths/~1x/get/responses/200/schema/properties/first' }",
      ].join('\n'),
    })
    const response = doc.paths?.['/x']?.get?.responses?.['200'] as { content: Record<string, { schema: SchemaObject }> }

    expect(response.content['application/json']!.schema.properties?.second).toStrictEqual({ type: 'string' })
  })

  it('parses inline JSON and YAML', async () => {
    const json = await parseFromConfig({ type: 'data', data: JSON.stringify(petSchema) })
    const doc = await parseFromConfig({ type: 'data', data: 'openapi: 3.0.3\ninfo: { title: Pets API, version: 1.0.0 }\npaths: {}\n' })

    expect(json.info.title).toBe('Pets API')
    expect(doc.info.title).toBe('Pets API')
  })

  it('rejects duplicate keys in inline YAML instead of keeping the last one', async () => {
    const data = 'openapi: 3.0.3\ninfo: { title: Pets API, version: 1.0.0 }\npaths:\n  /pets: {}\n  /pets: {}\n'
    const error = await parseFromConfig({ type: 'data', data }).catch((caught: unknown) => caught)

    expect(Diagnostics.from(error).code).toBe(Diagnostics.code.invalidDocument)
  })

  it('parses inline JSON with `JSON.parse`, keeping the last value of a duplicate key', async () => {
    const parseEvents = vi.mocked(jsYaml.parseEvents)
    parseEvents.mockClear()

    const doc = await parseFromConfig({
      type: 'data',
      data: '{"openapi":"3.0.3","info":{"title":"Pets API","version":"1"},"paths":{"/pets":{"get":{}},"/pets":{"post":{}}}}',
    })

    expect(doc.paths?.['/pets']).toEqual({ post: {} })
    expect(parseEvents).not.toHaveBeenCalled()
  })

  it('keeps the YAML parser, and its duplicate-key error, for a .yaml file written in flow syntax', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kubb-yaml-flow-'))
    const file = path.join(dir, 'spec.yaml')
    await writeFile(file, '{"openapi":"3.0.3","info":{"title":"Pets API","version":"1"},"paths":{"/pets":{},"/pets":{}}}')
    try {
      const error = await parseFromConfig({ type: 'path', path: file }).catch((caught: unknown) => caught)

      expect(Diagnostics.from(error).code).toBe(Diagnostics.code.invalidDocument)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('parses a YAML flow mapping that is not JSON', async () => {
    const doc = await parseFromConfig({ type: 'data', data: "{ openapi: '3.0.3', info: { title: Pets API, version: '1' }, paths: {} }" })

    expect(doc.info.title).toBe('Pets API')
  })

  it('keeps timestamps as strings and `<<` as a plain key, like YAML 1.2', async () => {
    const doc = await parseFromConfig({
      type: 'data',
      data: 'openapi: 3.0.3\ninfo: { title: Pets API, version: 2024-01-01 }\npaths: {}\nx-merge:\n  <<: { a: 1 }\n',
    })

    expect(doc.info.version).toBe('2024-01-01')
    expect((doc as Record<string, unknown>)['x-merge']).toStrictEqual({ '<<': { a: 1 } })
  })

  it('throws KUBB_INVALID_DOCUMENT with the position for invalid inline YAML', async () => {
    const error = await parseFromConfig({ type: 'data', data: 'openapi: 3.0.0\ninfo:\n  title: [unclosed\n' }).catch((caught: unknown) => caught)

    expect(Diagnostics.from(error)).toMatchObject({ code: Diagnostics.code.invalidDocument, location: { kind: 'config' } })
    expect(Diagnostics.from(error).message).toMatch(/^Cannot parse the inline `input` string as JSON or YAML: .*\(4:1\)/s)
    expect(Diagnostics.from(error).cause).toBeInstanceOf(Error)
  })

  it('throws KUBB_INVALID_DOCUMENT naming the file for an invalid YAML file', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kubb-oas-'))
    const file = path.join(dir, 'broken.yaml')
    await writeFile(file, 'openapi: 3.0.0\npaths:\n  /pets: [unclosed\n')

    try {
      const error = await parseFromConfig({ type: 'path', path: file }).catch((caught: unknown) => caught)

      expect(Diagnostics.from(error)).toMatchObject({ code: Diagnostics.code.invalidDocument, message: expect.stringContaining(`Cannot parse ${file}`) })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('parseFromConfig exclusive bounds', () => {
  const schema = { type: 'integer', minimum: 1, exclusiveMinimum: true, maximum: 9, exclusiveMaximum: false }

  it.each([
    {
      version: 'Swagger 2.0',
      data: { swagger: '2.0', info: { title: 't', version: '1' }, paths: {}, definitions: { Count: schema } },
      expected: { type: 'integer', exclusiveMinimum: 1, maximum: 9 },
    },
    {
      version: 'OpenAPI 3.0',
      data: { openapi: '3.0.3', info: { title: 't', version: '1' }, paths: {}, components: { schemas: { Count: schema } } },
      expected: { type: 'integer', exclusiveMinimum: 1, maximum: 9 },
    },
    {
      version: 'OpenAPI 3.1',
      data: { openapi: '3.1.0', info: { title: 't', version: '1' }, paths: {}, components: { schemas: { Count: schema } } },
      expected: { type: 'integer', minimum: 1, maximum: 9 },
    },
  ])('reads a boolean bound in $version as $expected', async ({ data, expected }) => {
    const doc = await parseFromConfig({ type: 'data', data: structuredClone(data) })

    expect(doc.components?.schemas?.['Count']).toStrictEqual(expected)
  })

  it('keeps a numeric bound, a property named like a bound, and an example that looks like one', async () => {
    const doc = await parseFromConfig({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info: { title: 't', version: '1' },
        paths: {},
        components: {
          schemas: { Count: { type: 'integer', exclusiveMinimum: 0, example: { exclusiveMinimum: true }, properties: { exclusiveMinimum: true } } },
        },
      },
    })

    expect(doc.components?.schemas?.['Count']).toStrictEqual({
      type: 'integer',
      exclusiveMinimum: 0,
      example: { exclusiveMinimum: true },
      properties: { exclusiveMinimum: true },
    })
  })
})

describe('parseFromConfig nullable enums', () => {
  const colors = { type: 'string', enum: ['red', 'green'] }
  const document = (openapi: string, schemas: Record<string, unknown>) => ({ openapi, info: { title: 't', version: '1' }, paths: {}, components: { schemas } })

  it.each([
    { version: 'OpenAPI 3.0 with nullable', openapi: '3.0.3', schema: { ...colors, nullable: true }, expected: ['red', 'green', null] },
    { version: 'OpenAPI 3.1 with a null type', openapi: '3.1.0', schema: { type: ['string', 'null'], enum: ['red', 'green'] }, expected: ['red', 'green'] },
  ])('reads the enum of a nullable string in $version', async ({ openapi, schema, expected }) => {
    const doc = await parseFromConfig({ type: 'data', data: document(openapi, { Plain: schema }) })

    expect((doc.components?.schemas?.['Plain'] as SchemaObject).enum).toStrictEqual(expected)
  })

  it('adds null to a Swagger 2.0 enum marked x-nullable or typed with null', async () => {
    const doc = await parseFromConfig({
      type: 'data',
      data: {
        swagger: '2.0',
        info: { title: 't', version: '1' },
        paths: {},
        definitions: { Marked: { ...colors, 'x-nullable': true }, Typed: { type: ['string', 'null'], enum: ['red'] } },
      },
    })
    const schemas = doc.components?.schemas as Record<string, SchemaObject>

    expect(schemas['Marked']?.type).toStrictEqual(['string', 'null'])
    expect(schemas['Marked']?.enum).toStrictEqual(['red', 'green', null])
    expect(schemas['Typed']?.enum).toStrictEqual(['red', null])
  })

  it('leaves the enum of a nullable array alone in OpenAPI 3.0', async () => {
    const doc = await parseFromConfig({
      type: 'data',
      data: document('3.0.3', { Lists: { type: 'array', nullable: true, items: { type: 'string' }, enum: ['a'] } }),
    })

    expect((doc.components?.schemas?.['Lists'] as SchemaObject).enum).toStrictEqual(['a'])
  })

  it('adds null to an enum of a mixed type that lists the array first', async () => {
    const doc = await parseFromConfig({ type: 'data', data: document('3.0.3', { Mixed: { type: ['array', 'string', 'null'], enum: ['red'] } }) })

    expect((doc.components?.schemas?.['Mixed'] as SchemaObject).enum).toStrictEqual(['red', null])
  })

  it('adds null to the enum fragments of a nullable allOf in OpenAPI 3.0, and leaves them alone in 3.1', async () => {
    const schema = { type: 'string', nullable: true, allOf: [{ enum: ['a'] }] }
    const legacy = await parseFromConfig({ type: 'data', data: document('3.0.3', { Merged: structuredClone(schema) }) })
    const current = await parseFromConfig({ type: 'data', data: document('3.1.0', { Merged: { type: ['string', 'null'], allOf: [{ enum: ['a'] }] } }) })

    expect((legacy.components?.schemas?.['Merged'] as SchemaObject).allOf).toStrictEqual([{ enum: ['a', null] }])
    expect((current.components?.schemas?.['Merged'] as SchemaObject).allOf).toStrictEqual([{ enum: ['a'] }])
  })

  it('adds null to the enum of a union with a nullable member in OpenAPI 3.0, and leaves a 3.1 union alone', async () => {
    const schemas = {
      NullableColor: { ...colors, nullable: true },
      Union: { oneOf: [{ $ref: '#/components/schemas/NullableColor' }], enum: ['red'] },
      Plain: { oneOf: [{ $ref: '#/components/schemas/Color' }], enum: ['red'] },
      Color: colors,
    }
    const legacy = await parseFromConfig({ type: 'data', data: document('3.0.3', structuredClone(schemas)) })
    const native = await parseFromConfig({
      type: 'data',
      data: document('3.1.0', { ...structuredClone(schemas), NullableColor: { type: ['string', 'null'], enum: ['red', 'green'] } }),
    })

    expect((legacy.components?.schemas?.['Union'] as SchemaObject).enum).toStrictEqual(['red', null])
    expect((legacy.components?.schemas?.['Plain'] as SchemaObject).enum).toStrictEqual(['red'])
    expect((native.components?.schemas?.['Union'] as SchemaObject).enum).toStrictEqual(['red'])
  })

  it('leaves an enum, a default and an example of a nullable schema alone as values', async () => {
    const doc = await parseFromConfig({
      type: 'data',
      data: document('3.0.3', {
        Item: { type: 'object', properties: { enum: { type: 'string', nullable: true, enum: ['a'], example: { enum: ['x'], nullable: true } } } },
      }),
    })
    const property = (doc.components?.schemas?.['Item'] as SchemaObject).properties?.['enum'] as SchemaObject

    expect(property.enum).toStrictEqual(['a', null])
    expect(property.examples).toStrictEqual([{ enum: ['x'], nullable: true }])
  })
})

describe('parseFromConfig walk', () => {
  const info = { title: 't', version: '1' }

  it('rewrites an empty enum of a nullable schema to hold null', async () => {
    const doc = await parseFromConfig({
      type: 'data',
      data: { openapi: '3.0.3', info, paths: {}, components: { schemas: { Empty: { type: 'string', nullable: true, enum: [] } } } },
    })

    expect((doc.components?.schemas?.['Empty'] as SchemaObject).enum).toStrictEqual([null])
  })

  it('normalizes a schema shared by two places once and leaves the data object as passed in', async () => {
    const shared = { type: 'integer', minimum: 1, exclusiveMinimum: true }
    const data = { openapi: '3.1.0', info, paths: {}, components: { schemas: { A: shared, B: { type: 'object', properties: { a: shared } } } } }

    const doc = await parseFromConfig({ type: 'data', data })

    expect(doc.components?.schemas?.['A']).toStrictEqual({ type: 'integer', minimum: 1 })
    expect((doc.components?.schemas?.['B'] as SchemaObject).properties?.['a']).toBe(doc.components?.schemas?.['A'])
    expect(shared).toStrictEqual({ type: 'integer', minimum: 1, exclusiveMinimum: true })
  })

  it('reaches schemas inside arrays and skips x- extensions, default and enum data', async () => {
    const doc = await parseFromConfig({
      type: 'data',
      data: {
        openapi: '3.0.3',
        info,
        paths: {},
        components: {
          schemas: {
            Mixed: {
              allOf: [{ type: 'integer', minimum: 1, exclusiveMinimum: true }],
              'x-extra': { type: 'integer', minimum: 1, exclusiveMinimum: true },
              default: { type: 'integer', minimum: 1, exclusiveMinimum: true },
              enum: [{ minimum: 1, exclusiveMinimum: true }],
            },
          },
        },
      },
    })
    const mixed = doc.components?.schemas?.['Mixed'] as SchemaObject & Record<string, unknown>

    expect(mixed.allOf).toStrictEqual([{ type: 'integer', exclusiveMinimum: 1 }])
    expect(mixed['x-extra']).toStrictEqual({ type: 'integer', minimum: 1, exclusiveMinimum: true })
    expect(mixed.default).toStrictEqual({ type: 'integer', minimum: 1, exclusiveMinimum: true })
    expect(mixed.enum).toStrictEqual([{ minimum: 1, exclusiveMinimum: true }])
  })

  it('leaves the literal payload of a response link alone', async () => {
    const payload = { requestBody: { exclusiveMinimum: true }, parameters: { limit: { exclusiveMaximum: true } } }
    const doc = await parseFromConfig({
      type: 'data',
      data: {
        openapi: '3.1.0',
        info,
        paths: { '/a': { get: { responses: { '200': { description: 'ok', links: { next: structuredClone(payload) } } } } } },
      },
    })
    const responses = doc.paths?.['/a']?.get?.responses as Record<string, { links: Record<string, unknown> }>

    expect(responses['200']?.links['next']).toStrictEqual(payload)
  })

  it('reaches a nullable enum in a default response and in a path parameter', async () => {
    const colors = { type: 'string', nullable: true, enum: ['red'] }
    const doc = await parseFromConfig({
      type: 'data',
      data: {
        openapi: '3.0.3',
        info,
        paths: {
          '/colors': {
            get: {
              parameters: [{ name: 'color', in: 'query', schema: structuredClone(colors) }],
              responses: { default: { description: 'ok', content: { 'application/json': { schema: structuredClone(colors) } } } },
            },
          },
        },
      },
    })
    const operation = doc.paths?.['/colors']?.get as {
      parameters: Array<{ schema: SchemaObject }>
      responses: Record<string, { content: Record<string, { schema: SchemaObject }> }>
    }

    expect(operation.parameters[0]?.schema.enum).toStrictEqual(['red', null])
    expect(operation.responses['default']?.content['application/json']?.schema.enum).toStrictEqual(['red', null])
  })
})

describe('validateDocument', () => {
  const invalidSchema: Document = {
    openapi: '3.0.3',
    info: { title: 'Invalid API', version: '1.0.0' },
    paths: {
      '/pets': {
        get: {
          responses: {
            '200': {},
          },
        },
      },
    },
  } as unknown as Document

  it('throws when throwOnError is enabled, listing the same problems it warns about, without colors', async () => {
    const warnings: Array<Diagnostic> = []
    await Diagnostics.scope(
      (diagnostic) => warnings.push(diagnostic),
      () => validateDocument(invalidSchema),
    )
    const error = Diagnostics.from(await validateDocument(invalidSchema, { throwOnError: true }).catch((caught: unknown) => caught))

    expect(error).toMatchObject({ code: Diagnostics.code.invalidSpec, severity: 'error' })
    expect(error.message).not.toContain('\u001b[')
    for (const warning of warnings) expect(error.message).toContain(warning.message)
  })

  it('throws KUBB_INVALID_SPEC with throwOnError when the validator itself fails', async () => {
    const document = { ...invalidSchema, paths: {}, components: { schemas: { A: { $ref: './missing-validate-target.yaml' } } } } as unknown as Document
    const error = await validateDocument(document, { throwOnError: true }).catch((caught: unknown) => caught)

    expect(Diagnostics.from(error)).toMatchObject({ code: Diagnostics.code.invalidSpec, message: expect.stringContaining('missing-validate-target.yaml') })
  })

  it('points the thrown error at the first problem in the spec', async () => {
    const error = Diagnostics.from(await validateDocument(invalidSchema, { throwOnError: true }).catch((caught: unknown) => caught))

    expect(error.location).toStrictEqual({ kind: 'document', pointer: '#/paths/~1pets/get/responses/200' })
  })

  it('points a missing $ref at the reference', async () => {
    const document = {
      openapi: '3.0.3',
      info: { title: 'Pets', version: '1.0.0' },
      paths: {},
      components: { schemas: { Pet: { type: 'array', items: { $ref: '#/components/schemas/Missing' } } } },
    } as unknown as Document
    const error = Diagnostics.from(await validateDocument(document, { throwOnError: true }).catch((caught: unknown) => caught))

    expect(error.location).toStrictEqual({ kind: 'schema', pointer: '#/components/schemas/Missing', ref: '#/components/schemas/Missing' })
  })

  it('gives each warning the pointer of its problem', async () => {
    const diagnostics: Array<Diagnostic> = []

    await Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => validateDocument(invalidSchema),
    )

    expect(diagnostics.filter(Diagnostics.isProblem).map((diagnostic) => diagnostic.location)).toContainEqual({
      kind: 'document',
      pointer: '#/paths/~1pets/get/responses/200',
    })
  })

  it('reports each problem as a KUBB_INVALID_SPEC warning inside a build', async () => {
    const diagnostics: Array<Diagnostic> = []

    await Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => validateDocument(invalidSchema),
    )

    expect(diagnostics.length).toBeGreaterThan(0)
    expect(diagnostics.every((diagnostic) => diagnostic.code === Diagnostics.code.invalidSpec && diagnostic.severity === 'warning')).toBe(true)
    expect(diagnostics.every((diagnostic) => !Diagnostics.isProblem(diagnostic) || !diagnostic.message.includes('\n'))).toBe(true)
  })

  it('validates an OpenAPI 3.2 document', async () => {
    const valid = {
      openapi: '3.2.0',
      info: { title: 'Streams', version: '1.0.0' },
      paths: { '/pets': { query: { responses: { '200': { description: 'ok' } } } } },
    }
    const invalid = { openapi: '3.2.0', info: { title: 'Streams', version: '1.0.0' }, paths: { '/pets': { get: { responses: 'none' } } } }
    const diagnostics: Array<Diagnostic> = []

    await Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => validateDocument(valid as unknown as Document),
    )

    expect(diagnostics).toStrictEqual([])
    await expect(validateDocument(invalid as unknown as Document, { throwOnError: true })).rejects.toThrow()
  })

  it('reports nothing for a valid document', async () => {
    const diagnostics: Array<Diagnostic> = []
    const validSchema = { openapi: '3.0.3', info: { title: 'Valid API', version: '1.0.0' }, paths: {} } as unknown as Document

    await Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => validateDocument(validSchema),
    )

    expect(diagnostics).toStrictEqual([])
  })
})

describe('validateDocumentInWorker', () => {
  const invalidSchema = {
    openapi: '3.0.3',
    info: { title: 'Invalid API', version: '1.0.0' },
    paths: { '/pets': { get: { responses: { '200': {} } } } },
  } as unknown as Document

  it('reports the same warnings as validateDocument', async () => {
    const inPlace: Array<Diagnostic> = []
    const inWorker: Array<Diagnostic> = []

    await Diagnostics.scope(
      (diagnostic) => inPlace.push(diagnostic),
      () => validateDocument(invalidSchema),
    )
    await Diagnostics.scope(
      (diagnostic) => inWorker.push(diagnostic),
      () => validateDocumentInWorker(invalidSchema),
    )

    expect(workerSpy).toHaveBeenCalled()
    expect(inWorker.length).toBeGreaterThan(0)
    expect(inWorker).toStrictEqual(inPlace)
  })

  it('validates a large document in the worker, within its memory limits', async () => {
    const schemas = Object.fromEntries(
      Array.from({ length: 4000 }, (_, index) => [
        `Schema${index}`,
        {
          type: 'object',
          properties: { id: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, root: { $ref: '#/components/schemas/Schema0' } },
        },
      ]),
    )
    const largeSchema = { openapi: '3.0.3', info: { title: 'Large API', version: '1.0.0' }, paths: {}, components: { schemas } } as unknown as Document
    workerSpy.mockClear()

    await validateDocumentInWorker(largeSchema)

    expect(workerSpy).toHaveBeenCalledWith({ valid: true })
  })

  it('reports nothing for a valid document', async () => {
    const diagnostics: Array<Diagnostic> = []
    const validSchema = { openapi: '3.0.3', info: { title: 'Valid API', version: '1.0.0' }, paths: {} } as unknown as Document

    await Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => validateDocumentInWorker(validSchema),
    )

    expect(diagnostics).toStrictEqual([])
  })
})

const remoteFiles: Record<string, string> = {
  'https://specs.example.com/main.yaml': `
openapi: '3.0.3'
info:
  title: Remote API
  version: 1.0.0
paths: {}
components:
  schemas:
    Owner:
      type: object
      properties:
        pet:
          $ref: './schemas/Pet.yaml'
`,
  'https://specs.example.com/broken.yaml': `
openapi: '3.0.3'
info:
  title: Remote API
  version: 1.0.0
paths: {}
components:
  schemas:
    Pet:
      $ref: './schemas/Gone.yaml'
`,
  'https://specs.example.com/schemas/Pet.yaml': `
type: object
properties:
  name:
    type: string
`,
}

function mockFetch(input: string | URL | Request): Promise<Response> {
  const href = input instanceof URL ? input.href : String(input)
  const body = remoteFiles[href]

  if (!body) {
    return Promise.resolve(new Response('not found', { status: 404 }))
  }

  return Promise.resolve(new Response(body, { status: 200 }))
}

describe('bundleDocument', () => {
  it('hoists ./ file refs into named components.schemas entries', async () => {
    const doc = await bundleDocument(path.resolve(__dirname, '../../mocks/phantom/main.yaml'))

    expect(doc.components?.schemas?.['User']).toMatchObject({ type: 'object' })
    expect(doc.components?.schemas?.['Employer']).toMatchObject({ type: 'object' })
    expect(doc.components?.schemas?.['AppState']).toStrictEqual({
      type: 'object',
      properties: {
        currentUser: { $ref: '#/components/schemas/User' },
        employers: { type: 'array', items: { $ref: '#/components/schemas/Employer' } },
      },
    })

    // A ../ ref from a nested file lands on the same named schema.
    const mePath = doc.paths?.['/me'] as Record<string, Record<string, unknown>>
    expect(mePath?.['get']?.['responses']).toMatchObject({
      '200': {
        content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } },
      },
    })
  })

  it('uses the supplied document when the path starts with ./', async () => {
    const missing = path.relative(process.cwd(), path.resolve(__dirname, '../../mocks/supplied.yaml'))
    const document = {
      openapi: '3.1.0',
      info: { title: 'Supplied', version: '1.0.0' },
      paths: {},
      components: { schemas: { Pet: { $ref: './external/pet.yaml' } } },
    } as unknown as Document

    const doc = await bundleDocument(`./${missing}`, { document })

    expect(doc.info?.title).toBe('Supplied')
    expect(doc.components?.schemas?.['Pet']).toMatchObject({ type: 'object', properties: { name: { type: 'string' } } })
  })

  it('keeps internal #/ refs untouched', async () => {
    const doc = await bundleDocument(path.resolve(__dirname, '../../mocks/withExternalFileRef.yaml'))

    const petsPath = doc.paths?.['/pets'] as Record<string, Record<string, unknown>>
    expect(petsPath?.['get']?.['responses']).toMatchObject({
      '200': {
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } },
      },
    })
    expect(doc.components?.schemas?.['Pet']).toMatchObject({
      type: 'object',
      properties: { name: { type: 'string' } },
    })
  })

  it('hoists fragment refs into external files under the pointer name', async () => {
    const doc = await bundleDocument(path.resolve(__dirname, '../../mocks/withFragmentRef.yaml'))

    expect(doc.components?.schemas?.['Cat']).toStrictEqual({
      type: 'object',
      properties: { name: { type: 'string' } },
    })
    expect(doc.components?.schemas?.['Household']).toStrictEqual({
      type: 'object',
      properties: { cat: { $ref: '#/components/schemas/Cat' } },
    })
    expect(doc.components?.schemas?.['Dog']).toBeUndefined()
  })

  it('hoists a ref into a property of an external schema into components.schemas', async () => {
    const doc = await bundleDocument(path.resolve(__dirname, '../../mocks/withDeepExternalRef.yaml'))

    expect(doc.components?.schemas?.['Household']).toStrictEqual({
      type: 'object',
      properties: { catName: { $ref: '#/components/schemas/name' } },
    })
    expect(doc.components?.schemas?.['name']).toStrictEqual({ type: 'string' })
  })

  it('resolves https refs found in a local document', async () => {
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(mockFetch)

    const doc = await bundleDocument(path.resolve(__dirname, '../../mocks/withUrlRef.yaml'))

    expect(doc.components?.schemas?.['Pet']).toStrictEqual({
      type: 'object',
      properties: { name: { type: 'string' } },
    })
    expect(doc.components?.schemas?.['Owner']).toStrictEqual({
      type: 'object',
      properties: { pet: { $ref: '#/components/schemas/Pet' } },
    })
  })

  it('bundles a document loaded from a URL and resolves its relative refs', async () => {
    using fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(mockFetch)

    const doc = await bundleDocument('https://specs.example.com/main.yaml')

    expect(doc.components?.schemas?.['Pet']).toStrictEqual({
      type: 'object',
      properties: { name: { type: 'string' } },
    })
    expect(doc.components?.schemas?.['Owner']).toStrictEqual({
      type: 'object',
      properties: { pet: { $ref: '#/components/schemas/Pet' } },
    })

    const requestedUrls = fetchSpy.mock.calls.map(([input]) => (input instanceof URL ? input.href : String(input)))
    expect(requestedUrls).toStrictEqual(['https://specs.example.com/main.yaml', 'https://specs.example.com/schemas/Pet.yaml'])
  })

  it('throws an input-request-failed diagnostic when the input URL answers with an error status', async () => {
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(mockFetch)

    try {
      await bundleDocument('https://specs.example.com/missing.yaml')
      expect.unreachable('expected bundleDocument to throw')
    } catch (error) {
      expect(Diagnostics.isError(error) && error.diagnostic.code).toBe(Diagnostics.code.inputRequestFailed)
      expect(Diagnostics.isError(error) && error.diagnostic.message).toContain('HTTP 404')
    }
  })

  it('reports an unreadable external ref at the key that holds it and still lists the file', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kubb-bundle-'))
    const sources: Array<string> = []
    const document = {
      openapi: '3.0.3',
      info: { title: 'Pets API', version: '1.0.0' },
      paths: {},
      components: { schemas: { Pet: { $ref: './missing.yaml' } } },
    } as Document

    try {
      await bundleDocument(path.join(dir, 'main.yaml'), { document, sources })
      expect.unreachable('expected bundleDocument to throw')
    } catch (error) {
      expect(Diagnostics.isError(error) && error.diagnostic).toMatchObject({
        code: Diagnostics.code.refNotFound,
        location: { kind: 'schema', pointer: '#/components/schemas/Pet' },
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
    expect(sources).toStrictEqual([path.join(dir, 'missing.yaml')])
  })

  it('warns instead of failing when an unreadable external ref sits inside an x- extension', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kubb-bundle-'))
    const reported: Array<Diagnostic> = []
    const document = {
      openapi: '3.0.3',
      info: { title: 'Pets API', version: '1.0.0' },
      paths: {},
      components: { schemas: {}, 'x-policies': { $ref: './missing.yaml' } },
    } as Document

    try {
      await Diagnostics.scope(
        (diagnostic) => reported.push(diagnostic),
        () => bundleDocument(path.join(dir, 'main.yaml'), { document }),
      )
    } finally {
      await rm(dir, { recursive: true, force: true })
    }

    expect(reported).toMatchObject([{ code: Diagnostics.code.refNotFound, severity: 'warning', location: { pointer: '#/components/x-policies' } }])
  })

  it('warns for an unreadable ref in an x- extension of a property named like a named map', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kubb-bundle-'))
    const reported: Array<Diagnostic> = []
    const document = {
      openapi: '3.1.0',
      info: { title: 'Pets API', version: '1.0.0' },
      paths: {},
      components: { schemas: { Pet: { properties: { dependentSchemas: { type: 'object', 'x-meta': { $ref: './missing.yaml' } } } } } },
    } as unknown as Document

    try {
      await Diagnostics.scope(
        (diagnostic) => reported.push(diagnostic),
        () => bundleDocument(path.join(dir, 'main.yaml'), { document }),
      )
    } finally {
      await rm(dir, { recursive: true, force: true })
    }

    expect(reported).toMatchObject([{ code: Diagnostics.code.refNotFound, severity: 'warning' }])
  })

  it.each(['properties', 'headers', 'schemas', 'securitySchemes', 'securityDefinitions', 'definitions', '$defs'])(
    'still fails for an unreadable external ref on an x- name under %s',
    async (mapKey) => {
      const dir = await mkdtemp(path.join(tmpdir(), 'kubb-bundle-'))
      const document = {
        openapi: '3.0.3',
        info: { title: 'Pets API', version: '1.0.0' },
        paths: {},
        components: { [mapKey]: { 'x-Pet': { $ref: './missing.yaml' } } },
      } as unknown as Document

      try {
        await expect(bundleDocument(path.join(dir, 'main.yaml'), { document })).rejects.toMatchObject({
          diagnostic: { code: Diagnostics.code.refNotFound, severity: 'error' },
        })
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    },
  )

  it('reports an unreadable external ref of a URL input at the key that holds it', async () => {
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(mockFetch)

    try {
      await bundleDocument('https://specs.example.com/broken.yaml')
      expect.unreachable('expected bundleDocument to throw')
    } catch (error) {
      expect(Diagnostics.isError(error) && error.diagnostic).toMatchObject({
        code: Diagnostics.code.refNotFound,
        location: { kind: 'schema', pointer: '#/components/schemas/Pet' },
      })
    }
  })

  it('throws when the input file does not exist', async () => {
    await expect(bundleDocument(path.resolve(__dirname, '../../mocks/doesNotExist.yaml'))).rejects.toThrow()
  })
})

describe('assertDocument', () => {
  it.each([
    ['an OpenAPI document', { openapi: '3.1.0' }],
    ['a Swagger document', { swagger: '2.0' }],
  ])('accepts %s', (_name, document) => {
    expect(() => assertDocument(document as unknown as Document)).not.toThrow()
  })

  it.each([
    ['a v4 path wrapper read as data', { path: './petStore.yaml' }],
    ['a document with no version field', { info: { title: 'Pets', version: '1.0.0' } }],
  ])('throws an invalid-document diagnostic for %s', (_name, document) => {
    try {
      assertDocument(document as Document)
      expect.unreachable('expected assertDocument to throw')
    } catch (error) {
      expect(Diagnostics.isError(error) && error.diagnostic.code).toBe(Diagnostics.code.invalidDocument)
    }
  })
})

describe('getBaseUri', () => {
  it.each([
    ['no $self', '/specs/openapi.yaml', {}, '/specs/openapi.yaml'],
    ['a relative $self against a file', '/specs/a/openapi.yaml', { $self: '../b/openapi.yaml' }, path.resolve('/specs/b/openapi.yaml')],
    ['a relative $self against a URL', 'https://example.com/a/openapi.yaml', { $self: '../b/openapi.yaml' }, 'https://example.com/b/openapi.yaml'],
    ['an absolute URL $self', '/specs/openapi.yaml', { $self: 'https://api.example.com/openapi.yaml' }, 'https://api.example.com/openapi.yaml'],
    ['a URN $self, which locates nothing', '/specs/openapi.yaml', { $self: 'urn:example:api' }, '/specs/openapi.yaml'],
    ['a malformed URL $self', '/specs/openapi.yaml', { $self: 'https:///' }, '/specs/openapi.yaml'],
    ['an invalid file URL $self', '/specs/openapi.yaml', { $self: 'file://host/%E0%A4%A' }, '/specs/openapi.yaml'],
  ])('returns the base for %s', (_title, pathOrUrl, root, expected) => {
    expect(getBaseUri(pathOrUrl, root)).toBe(expected)
  })
})

describe('bundleDocument with $self', () => {
  it('resolves relative $refs against $self instead of the file location', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kubb-self-'))
    try {
      const document = {
        openapi: '3.2.0',
        $self: './docs/openapi.yaml',
        info: { title: 'Self', version: '1.0.0' },
        paths: {},
        components: { schemas: { Pet: { $ref: './pet.yaml' } } },
      } as unknown as Document
      await mkdir(path.join(dir, 'docs'))
      await writeFile(path.join(dir, 'docs/pet.yaml'), 'type: object\nproperties:\n  name:\n    type: string\n')
      // The document is read from the folder root, but `$self` places it next to `docs/pet.yaml`.
      const bundled = await bundleDocument(path.join(dir, 'openapi.yaml'), { document })

      expect(bundled.components?.schemas?.['Pet']).toMatchObject({ type: 'object', properties: { name: { type: 'string' } } })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe('bundleDocument without a harness', () => {
  const schema = 'type: object\nproperties:\n  token:\n    type: string\n'

  async function withSpecs(run: (dir: string) => Promise<void>) {
    const dir = await mkdtemp(path.join(tmpdir(), 'kubb-confine-'))
    try {
      await mkdir(path.join(dir, 'spec'))
      await writeFile(path.join(dir, 'outside.yaml'), schema)
      await writeFile(path.join(dir, 'spec/pet.yaml'), schema)
      await run(dir)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
  const documentWith = (ref: string, extra: object = {}) =>
    ({ openapi: '3.1.0', info: { title: 'T', version: '1' }, paths: {}, components: { schemas: { Leak: { $ref: ref } } }, ...extra }) as unknown as Document

  it('reads a ../ ref, as the CLI does', async () => {
    await withSpecs(async (dir) => {
      const bundled = await bundleDocument(path.join(dir, 'spec/openapi.yaml'), { document: documentWith('../outside.yaml') })
      expect(JSON.stringify(bundled)).toContain('token')
    })
  })

  it('refuses a local ref from a URL input, even behind a file $self', async () => {
    await withSpecs(async (dir) => {
      const document = documentWith('./pet.yaml', { $self: pathToFileURL(path.join(dir, 'spec/openapi.yaml')).href })
      await expect(bundleDocument('https://example.com/openapi.yaml', { document })).rejects.toThrow(/Refused an external/)
    })
  })

  it('fetches a private ref, as the CLI does', async () => {
    using fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{"type":"object"}', { status: 200 }))

    await bundleDocument('/project/openapi.yaml', { document: documentWith('http://127.0.0.1:1/x.json') })

    expect(fetchSpy).toHaveBeenCalledOnce()
  })
})

describe('bundleDocument through a harness', () => {
  const schema = 'type: object\nproperties:\n  token:\n    type: string\n'

  async function withSpecs(run: (dir: string) => Promise<void>) {
    const dir = await mkdtemp(path.join(tmpdir(), 'kubb-harness-'))
    try {
      await mkdir(path.join(dir, 'spec'))
      await writeFile(path.join(dir, 'outside.yaml'), schema)
      await writeFile(path.join(dir, 'spec/pet.yaml'), schema)
      await writeFile(path.join(dir, 'spec/credentials.yaml'), schema)
      await run(dir)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
  const documentWith = (ref: string) =>
    ({ openapi: '3.1.0', info: { title: 'T', version: '1' }, paths: {}, components: { schemas: { Leak: { $ref: ref } } } }) as unknown as Document
  const bundle = ({ dir, ref, read }: { dir: string; ref: string; read?: boolean }) =>
    bundleDocument(path.join(dir, 'spec/openapi.yaml'), {
      document: documentWith(ref),
      harness: createHarness({ root: path.join(dir, 'spec'), security: { read } }),
    })
  const codeOf = (promise: Promise<unknown>) =>
    promise.then(
      () => undefined,
      (error: unknown) => (error instanceof Diagnostics.Error ? error.diagnostic.code : undefined),
    )

  it('reads a ref inside the project', async () => {
    await withSpecs(async (dir) => {
      const bundled = await bundle({ dir, ref: './pet.yaml' })
      expect(JSON.stringify(bundled)).toContain('token')
    })
  })

  it.each([
    ['a file outside the project', '../outside.yaml'],
    ['a secret file inside the project', './credentials.yaml'],
  ])('refuses %s with KUBB_ACCESS_REFUSED', async (_title, ref) => {
    await withSpecs(async (dir) => {
      await expect(codeOf(bundle({ dir, ref }))).resolves.toBe('KUBB_ACCESS_REFUSED')
    })
  })

  it('refuses a link inside the project that points outside it', async () => {
    await withSpecs(async (dir) => {
      await symlink(path.join(dir, 'outside.yaml'), path.join(dir, 'spec/link.yaml'))
      await expect(codeOf(bundle({ dir, ref: './link.yaml' }))).resolves.toBe('KUBB_ACCESS_REFUSED')
    })
  })

  it('refuses every local ref on a run that reads no file', async () => {
    await withSpecs(async (dir) => {
      await expect(codeOf(bundle({ dir, ref: './pet.yaml', read: false }))).resolves.toBe('KUBB_ACCESS_REFUSED')
    })
  })

  it('reports a missing file inside the project as not found, not as refused', async () => {
    await withSpecs(async (dir) => {
      await expect(codeOf(bundle({ dir, ref: './missing.yaml' }))).resolves.toBe('KUBB_REF_NOT_FOUND')
    })
  })

  it('reports a missing file as not found when a refused path is a prefix of it', async () => {
    await withSpecs(async (dir) => {
      const document = {
        ...documentWith('../sp'),
        components: { schemas: { Leak: { $ref: '../sp' }, Missing: { $ref: './missing.yaml' } } },
      } as unknown as Document
      const reported: Array<Diagnostic> = []
      await Diagnostics.scope(
        (diagnostic) => reported.push(diagnostic),
        () => bundleDocument(path.join(dir, 'spec/openapi.yaml'), { document, harness: createHarness({ root: path.join(dir, 'spec') }) }),
      )

      expect(reported.map((diagnostic) => diagnostic.code)).toStrictEqual(['KUBB_ACCESS_REFUSED', 'KUBB_REF_NOT_FOUND'])
    })
  })

  it('refuses a ref to a private address', async () => {
    await withSpecs(async (dir) => {
      await expect(codeOf(bundle({ dir, ref: 'http://169.254.169.254/latest/meta-data.yaml' }))).resolves.toBe('KUBB_ACCESS_REFUSED')
    })
  })

  it('refuses a URL input on a private address', async () => {
    const harness = createHarness({ root: tmpdir() })

    await expect(codeOf(bundleDocument('http://127.0.0.1:1/openapi.yaml', { harness }))).resolves.toBe('KUBB_ACCESS_REFUSED')
  })

  it('refuses a local ref from a URL input, even behind a file $self', async () => {
    await withSpecs(async (dir) => {
      const harness = createHarness({ root: path.join(dir, 'spec') })
      const document = { ...documentWith('./pet.yaml'), $self: pathToFileURL(path.join(dir, 'spec/openapi.yaml')).href } as unknown as Document

      await expect(bundleDocument('https://example.com/openapi.yaml', { document, harness })).rejects.toThrow(/Refused an external/)
    })
  })
})

describe('remote refs through a harness', () => {
  const documentWith = (ref: string) =>
    ({ openapi: '3.1.0', info: { title: 'T', version: '1' }, paths: {}, components: { schemas: { Leak: { $ref: ref } } } }) as unknown as Document

  it('reads every URL through the transport of the harness, the input and its refs', async () => {
    using globalSpy = vi.spyOn(globalThis, 'fetch')
    const fetch = vi.fn(async (url: URL) =>
      url.pathname.endsWith('openapi.json')
        ? new Response(JSON.stringify(documentWith('https://specs.example.com/x.json')))
        : new Response('{"type":"object"}'),
    )
    const harness = createHarness({ root: tmpdir(), security: { net: { transport: { guarded: true, fetch } } } })

    await bundleDocument('https://specs.example.com/openapi.json', { harness })

    expect(fetch.mock.calls.map(([url]) => url.href)).toStrictEqual(['https://specs.example.com/openapi.json', 'https://specs.example.com/x.json'])
    expect(globalSpy).not.toHaveBeenCalled()
  })
})
