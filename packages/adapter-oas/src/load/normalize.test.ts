import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import http from 'node:http'
import net from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as jsYaml from 'js-yaml'
import { describe, expect, it, vi } from 'vitest'
import { createPublicFetch } from '@internals/utils'
import { type Diagnostic, Diagnostics } from '@kubb/kit'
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

  it('throws KUBB_INVALID_DOCUMENT for inline YAML with several documents', async () => {
    const error = await parseFromConfig({ type: 'data', data: 'openapi: 3.0.3\n---\nopenapi: 3.1.0\n' }).catch((caught: unknown) => caught)

    expect(Diagnostics.from(error)).toMatchObject({ code: Diagnostics.code.invalidDocument, message: expect.stringContaining('2 YAML documents') })
  })

  it('throws KUBB_INVALID_DOCUMENT for an inline object with a reference cycle', async () => {
    const node: Record<string, unknown> = { type: 'object', properties: {} }
    ;(node.properties as Record<string, unknown>).children = { type: 'array', items: node }
    const data = { openapi: '3.1.0', info: { title: 'Tree', version: '1' }, paths: {}, components: { schemas: { Node: node } } }
    const error = await parseFromConfig({ type: 'data', data }).catch((caught: unknown) => caught)

    expect(Diagnostics.from(error)).toMatchObject({
      code: Diagnostics.code.invalidDocument,
      message: expect.stringContaining('#/components/schemas/Node/properties/children/items'),
    })
  })

  it('accepts an inline object that shares one object in several places', async () => {
    const shared = { type: 'string' }
    const data = { openapi: '3.1.0', info: { title: 'Shared', version: '1' }, paths: {}, components: { schemas: { A: shared, B: shared } } }

    await expect(parseFromConfig({ type: 'data', data })).resolves.toMatchObject({ components: { schemas: { A: shared, B: shared } } })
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

  it('throws KUBB_INVALID_DOCUMENT with the line and column for invalid inline YAML', async () => {
    const error = await parseFromConfig({ type: 'data', data: 'openapi: 3.0.0\ninfo:\n  title: [unclosed\n' }).catch((caught: unknown) => caught)

    expect(Diagnostics.from(error)).toMatchObject({ code: Diagnostics.code.invalidDocument, location: { kind: 'config' } })
    expect(Diagnostics.from(error).message).toBe('Cannot parse the inline `input` string as JSON or YAML: deficient indentation at line 4, column 1')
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
  it('validates an OpenAPI 3.2 document in the worker', async () => {
    const document = {
      openapi: '3.2.0',
      info: { title: 'Streams', version: '1.0.0' },
      paths: { '/pets': { get: { responses: 'none' } } },
    } as unknown as Document
    const diagnostics: Array<Diagnostic> = []
    workerSpy.mockClear()

    await Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      () => validateDocumentInWorker(document),
    )

    expect(workerSpy).toHaveBeenCalledWith(expect.objectContaining({ valid: false }))
    expect(diagnostics.length).toBeGreaterThan(0)
    expect(diagnostics.every((diagnostic) => diagnostic.code === Diagnostics.code.invalidSpec)).toBe(true)
  })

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
  it.each([
    { file: 'name.yaml', text: 'Rex\n', expected: 'Rex' },
    { file: 'count.yaml', text: '3\n', expected: 3 },
    { file: 'flag.yaml', text: 'true\n', expected: true },
  ])('inlines the scalar of $file when a ref points at it', async ({ file, text, expected }) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kubb-scalar-ref-'))
    try {
      await writeFile(path.join(dir, file), text)
      await writeFile(
        path.join(dir, 'openapi.yaml'),
        `openapi: 3.1.0\ninfo: { title: T, version: '1' }\npaths: {}\ncomponents:\n  schemas:\n    Pet:\n      type: object\n      default: { $ref: './${file}' }\n`,
      )
      const doc = await bundleDocument(path.join(dir, 'openapi.yaml'))

      expect((doc.components?.schemas?.Pet as SchemaObject).default).toStrictEqual(expected)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it.each([
    { title: 'an empty file', text: '' },
    { title: 'a bare scalar', text: 'hello\n' },
  ])('reports $title set as input as not a document', async ({ text }) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'kubb-scalar-input-'))
    try {
      const file = path.join(dir, 'openapi.yaml')
      await writeFile(file, text)
      const error = await parseFromConfig({ type: 'path', path: file })
        .then(assertDocument)
        .catch((caught: unknown) => caught)

      expect(Diagnostics.from(error)).toMatchObject({
        code: Diagnostics.code.invalidDocument,
        message: expect.stringContaining('not an OpenAPI or Swagger document'),
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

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

describe('bundleDocument file confinement', () => {
  const secret = 'type: object\nproperties:\n  token:\n    type: string\n'

  async function withSpecs(run: (dir: string) => Promise<void>) {
    const dir = await mkdtemp(path.join(tmpdir(), 'kubb-confine-'))
    try {
      await mkdir(path.join(dir, 'spec'))
      await writeFile(path.join(dir, 'secret.yaml'), secret)
      await writeFile(path.join(dir, 'spec/pet.yaml'), secret)
      await run(dir)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
  const documentWith = (ref: string, extra: object = {}) =>
    ({ openapi: '3.1.0', info: { title: 'T', version: '1' }, paths: {}, components: { schemas: { Leak: { $ref: ref } } }, ...extra }) as unknown as Document

  // As a Studio agent loads a spec: only the `spec` folder is allowed unless a test says otherwise.
  const bundle = (dir: string, document: Document, fileRefs: Array<string> = [path.join(dir, 'spec')]) =>
    bundleDocument(path.join(dir, 'spec/openapi.yaml'), { document, fileRefs })

  it('reads a ../ ref without fileRefs, as the CLI does', async () => {
    await withSpecs(async (dir) => {
      const bundled = await bundleDocument(path.join(dir, 'spec/openapi.yaml'), { document: documentWith('../secret.yaml') })
      expect(JSON.stringify(bundled)).toContain('token')
    })
  })

  it.each([
    ['a ../ ref', '../secret.yaml', {}],
    ['a ref behind a $self that leaves the folder', './secret.yaml', { $self: '../openapi.yaml' }],
  ])('refuses %s outside the fileRefs folders', async (_title, ref, extra) => {
    await withSpecs(async (dir) => {
      await expect(bundle(dir, documentWith(ref, extra))).rejects.toThrow(/Refused an external/)
    })
  })

  it('reads a ../ ref inside a fileRefs folder', async () => {
    await withSpecs(async (dir) => {
      const bundled = await bundle(dir, documentWith('../secret.yaml'), [dir])
      expect(JSON.stringify(bundled)).toContain('token')
    })
  })

  it('refuses a link inside an allowed folder that points outside it', async () => {
    await withSpecs(async (dir) => {
      await symlink(path.join(dir, 'secret.yaml'), path.join(dir, 'spec/link.yaml'))
      await expect(bundle(dir, documentWith('./link.yaml'))).rejects.toThrow(/Refused an external/)
    })
  })

  it('reads a ref inside a fileRefs folder', async () => {
    await withSpecs(async (dir) => {
      const bundled = await bundle(dir, documentWith('./pet.yaml'))
      expect(JSON.stringify(bundled)).toContain('token')
    })
  })

  it('reports a missing file inside the folder as not found, not as refused', async () => {
    await withSpecs(async (dir) => {
      await expect(bundle(dir, documentWith('./missing.yaml'))).rejects.toThrow(/Could not bundle/)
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
        () => bundle(dir, document),
      )

      expect(reported.map((diagnostic) => diagnostic.message)).toStrictEqual([
        expect.stringMatching(/^Refused an external/),
        expect.stringMatching(/^Could not bundle/),
      ])
    })
  })

  it('refuses every local ref when fileRefs is empty', async () => {
    await withSpecs(async (dir) => {
      await expect(bundle(dir, documentWith('./pet.yaml'), [])).rejects.toThrow(/Refused an external/)
    })
  })

  it('refuses a local ref from a URL input, even behind a file $self', async () => {
    await withSpecs(async (dir) => {
      const document = documentWith('./pet.yaml', { $self: pathToFileURL(path.join(dir, 'spec/openapi.yaml')).href })
      await expect(bundleDocument('https://example.com/openapi.yaml', { document })).rejects.toThrow(/Refused an external/)
    })
  })
})

describe('remote refs on a host that limits files', () => {
  const documentWith = (ref: string) =>
    ({ openapi: '3.1.0', info: { title: 'T', version: '1' }, paths: {}, components: { schemas: { Leak: { $ref: ref } } } }) as unknown as Document
  const pet = () => new Response('{"type":"object"}', { status: 200 })

  // api-ref-bundler reads a dotless host such as `http://localhost/x.yaml` as a relative file path, which fileRefs already refuses.
  it.each(['http://127.0.0.1:1/x.yaml', 'http://169.254.169.254/latest/meta-data'])('refuses %s with fileRefs: [] and never fetches it', async (ref) => {
    using fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => pet())

    await expect(bundleDocument('/project/openapi.yaml', { document: documentWith(ref), fileRefs: [] })).rejects.toThrow(/not public/)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('still fetches a private ref without fileRefs, as the CLI does', async () => {
    using fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => pet())

    await bundleDocument('/project/openapi.yaml', { document: documentWith('http://127.0.0.1:1/x.json') })

    expect(fetchSpy).toHaveBeenCalledOnce()
  })

  it('reads every URL through the given fetch, the input and its refs', async () => {
    using globalSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => pet())
    const scoped = vi.fn(async (input: string | URL, _init?: RequestInit) =>
      String(input).endsWith('openapi.json') ? new Response(JSON.stringify(documentWith('https://specs.example.com/x.json'))) : pet(),
    )

    await bundleDocument('https://specs.example.com/openapi.json', { fileRefs: [], fetch: scoped as unknown as typeof fetch })

    expect(scoped.mock.calls.map(([input]) => String(input))).toStrictEqual(['https://specs.example.com/openapi.json', 'https://specs.example.com/x.json'])
    expect(globalSpy).not.toHaveBeenCalled()
  })

  it('refuses a ref that redirects to a host that is not public', async () => {
    const servers: Array<http.Server> = []
    const serve = async (host: string, handler: http.RequestListener) => {
      const server = http.createServer(handler)
      servers.push(server)
      await new Promise<void>((resolve) => server.listen(0, host, resolve))
      return `http://${host}:${(server.address() as AddressInfo).port}`
    }
    // Only 127.0.0.2 is blocked, so two loopback servers play a public host and a private one.
    const blocked = new net.BlockList()
    blocked.addAddress('127.0.0.2', 'ipv4')
    try {
      const secret = await serve('127.0.0.2', (_req, res) => res.end('{"type":"object"}'))
      const ref = await serve('127.0.0.1', (_req, res) => res.writeHead(302, { location: `${secret}/x.json` }).end())

      await expect(
        bundleDocument('/project/openapi.yaml', { document: documentWith(`${ref}/x.json`), fileRefs: [], fetch: createPublicFetch({ blocked }) }),
      ).rejects.toThrow(/Refused an external `\$ref` to a host that is not public/)
    } finally {
      await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))))
    }
  })
})
