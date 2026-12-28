import { describe, expect, it } from 'vitest'
import { type AdapterSource, Diagnostics } from '@kubb/kit'
import type { SchemaObject } from '@kubb/schema-json'
import { adapterOas } from '../adapter.ts'
import type { Document } from '../types.ts'

async function parseDocument(data: unknown): Promise<Document> {
  const { document } = await adapterOas({ validate: false }).parse({ type: 'data', data } as AdapterSource)
  return document!
}

describe('upgradeDocument', () => {
  it('upgrades an unquoted `swagger: 2.0` instead of dropping its definitions', async () => {
    const doc = await parseDocument(
      'swagger: 2.0\ninfo: { title: t, version: 1.0.0 }\npaths: {}\ndefinitions:\n  Pet:\n    properties:\n      name: { type: string }\n',
    )

    expect(doc.openapi).toMatch(/^3\.1/)
    expect(doc.components?.schemas).toHaveProperty('Pet')
  })

  it.each([
    ['a v4 path wrapper read as data', { path: './petStore.yaml' }],
    ['a document with no version field', { info: { title: 'Pets', version: '1.0.0' } }],
  ])('refuses %s', async (_name, data) => {
    await expect(parseDocument(data)).rejects.toMatchObject({ diagnostic: { code: Diagnostics.code.invalidDocument } })
  })

  it('resolves a Swagger 2.0 ref into a response schema after the upgrade', async () => {
    const doc = await parseDocument(
      [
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
    )
    const response = doc.paths?.['/x']?.get?.responses?.['200'] as { content: Record<string, { schema: SchemaObject }> }

    expect(response.content['application/json']!.schema.properties?.second).toStrictEqual({ type: 'string' })
  })
})

describe('upgradeDocument exclusive bounds', () => {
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
    const doc = await parseDocument(structuredClone(data))

    expect(doc.components?.schemas?.['Count']).toStrictEqual(expected)
  })

  it('keeps a numeric bound, a property named like a bound, and an example that looks like one', async () => {
    const doc = await parseDocument({
      openapi: '3.1.0',
      info: { title: 't', version: '1' },
      paths: {},
      components: {
        schemas: { Count: { type: 'integer', exclusiveMinimum: 0, example: { exclusiveMinimum: true }, properties: { exclusiveMinimum: true } } },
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

describe('upgradeDocument nullable enums', () => {
  const colors = { type: 'string', enum: ['red', 'green'] }
  const document = (openapi: string, schemas: Record<string, unknown>) => ({ openapi, info: { title: 't', version: '1' }, paths: {}, components: { schemas } })

  it.each([
    { version: 'OpenAPI 3.0 with nullable', openapi: '3.0.3', schema: { ...colors, nullable: true }, expected: ['red', 'green', null] },
    { version: 'OpenAPI 3.1 with a null type', openapi: '3.1.0', schema: { type: ['string', 'null'], enum: ['red', 'green'] }, expected: ['red', 'green'] },
  ])('reads the enum of a nullable string in $version', async ({ openapi, schema, expected }) => {
    const doc = await parseDocument(document(openapi, { Plain: schema }))

    expect((doc.components?.schemas?.['Plain'] as SchemaObject).enum).toStrictEqual(expected)
  })

  it('adds null to a Swagger 2.0 enum marked x-nullable or typed with null', async () => {
    const doc = await parseDocument({
      swagger: '2.0',
      info: { title: 't', version: '1' },
      paths: {},
      definitions: { Marked: { ...colors, 'x-nullable': true }, Typed: { type: ['string', 'null'], enum: ['red'] } },
    })
    const schemas = doc.components?.schemas as Record<string, SchemaObject>

    expect(schemas['Marked']?.type).toStrictEqual(['string', 'null'])
    expect(schemas['Marked']?.enum).toStrictEqual(['red', 'green', null])
    expect(schemas['Typed']?.enum).toStrictEqual(['red', null])
  })

  it('leaves the enum of a nullable array alone in OpenAPI 3.0', async () => {
    const doc = await parseDocument(document('3.0.3', { Lists: { type: 'array', nullable: true, items: { type: 'string' }, enum: ['a'] } }))

    expect((doc.components?.schemas?.['Lists'] as SchemaObject).enum).toStrictEqual(['a'])
  })

  it('adds null to an enum of a mixed type that lists the array first', async () => {
    const doc = await parseDocument(document('3.0.3', { Mixed: { type: ['array', 'string', 'null'], enum: ['red'] } }))

    expect((doc.components?.schemas?.['Mixed'] as SchemaObject).enum).toStrictEqual(['red', null])
  })

  it('adds null to the enum fragments of a nullable allOf in OpenAPI 3.0, and leaves them alone in 3.1', async () => {
    const schema = { type: 'string', nullable: true, allOf: [{ enum: ['a'] }] }
    const legacy = await parseDocument(document('3.0.3', { Merged: structuredClone(schema) }))
    const current = await parseDocument(document('3.1.0', { Merged: { type: ['string', 'null'], allOf: [{ enum: ['a'] }] } }))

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
    const legacy = await parseDocument(document('3.0.3', structuredClone(schemas)))
    const native = await parseDocument(document('3.1.0', { ...structuredClone(schemas), NullableColor: { type: ['string', 'null'], enum: ['red', 'green'] } }))

    expect((legacy.components?.schemas?.['Union'] as SchemaObject).enum).toStrictEqual(['red', null])
    expect((legacy.components?.schemas?.['Plain'] as SchemaObject).enum).toStrictEqual(['red'])
    expect((native.components?.schemas?.['Union'] as SchemaObject).enum).toStrictEqual(['red'])
  })

  it('leaves an enum, a default and an example of a nullable schema alone as values', async () => {
    const doc = await parseDocument(
      document('3.0.3', {
        Item: { type: 'object', properties: { enum: { type: 'string', nullable: true, enum: ['a'], example: { enum: ['x'], nullable: true } } } },
      }),
    )
    const property = (doc.components?.schemas?.['Item'] as SchemaObject).properties?.['enum'] as SchemaObject

    expect(property.enum).toStrictEqual(['a', null])
    expect(property.examples).toStrictEqual([{ enum: ['x'], nullable: true }])
  })
})

describe('upgradeDocument walk', () => {
  const info = { title: 't', version: '1' }

  it('rewrites an empty enum of a nullable schema to hold null', async () => {
    const doc = await parseDocument({ openapi: '3.0.3', info, paths: {}, components: { schemas: { Empty: { type: 'string', nullable: true, enum: [] } } } })

    expect((doc.components?.schemas?.['Empty'] as SchemaObject).enum).toStrictEqual([null])
  })

  it('normalizes a schema shared by two places once and leaves the data object as passed in', async () => {
    const shared = { type: 'integer', minimum: 1, exclusiveMinimum: true }
    const data = { openapi: '3.1.0', info, paths: {}, components: { schemas: { A: shared, B: { type: 'object', properties: { a: shared } } } } }

    const doc = await parseDocument(data)

    expect(doc.components?.schemas?.['A']).toStrictEqual({ type: 'integer', minimum: 1 })
    expect((doc.components?.schemas?.['B'] as SchemaObject).properties?.['a']).toBe(doc.components?.schemas?.['A'])
    expect(shared).toStrictEqual({ type: 'integer', minimum: 1, exclusiveMinimum: true })
  })

  it('reaches schemas inside arrays and skips x- extensions, default and enum data', async () => {
    const doc = await parseDocument({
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
    })
    const mixed = doc.components?.schemas?.['Mixed'] as SchemaObject & Record<string, unknown>

    expect(mixed.allOf).toStrictEqual([{ type: 'integer', exclusiveMinimum: 1 }])
    expect(mixed['x-extra']).toStrictEqual({ type: 'integer', minimum: 1, exclusiveMinimum: true })
    expect(mixed.default).toStrictEqual({ type: 'integer', minimum: 1, exclusiveMinimum: true })
    expect(mixed.enum).toStrictEqual([{ minimum: 1, exclusiveMinimum: true }])
  })

  it('leaves the literal payload of a response link alone', async () => {
    const payload = { requestBody: { exclusiveMinimum: true }, parameters: { limit: { exclusiveMaximum: true } } }
    const doc = await parseDocument({
      openapi: '3.1.0',
      info,
      paths: { '/a': { get: { responses: { '200': { description: 'ok', links: { next: structuredClone(payload) } } } } } },
    })
    const responses = doc.paths?.['/a']?.get?.responses as Record<string, { links: Record<string, unknown> }>

    expect(responses['200']?.links['next']).toStrictEqual(payload)
  })

  it('reaches a nullable enum in a default response and in a path parameter', async () => {
    const colors = { type: 'string', nullable: true, enum: ['red'] }
    const doc = await parseDocument({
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
    })
    const operation = doc.paths?.['/colors']?.get as {
      parameters: Array<{ schema: SchemaObject }>
      responses: Record<string, { content: Record<string, { schema: SchemaObject }> }>
    }

    expect(operation.parameters[0]?.schema.enum).toStrictEqual(['red', null])
    expect(operation.responses['default']?.content['application/json']?.schema.enum).toStrictEqual(['red', null])
  })
})
