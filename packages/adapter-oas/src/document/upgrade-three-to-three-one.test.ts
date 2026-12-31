import { readFileSync } from 'node:fs'
import path from 'node:path'
import { upgradeFromThreeToThreeOne } from '@scalar/openapi-upgrader/3.0-to-3.1'
import { load } from 'js-yaml'
import { describe, expect, it } from 'vitest'
import { upgradeThreeToThreeOne } from './upgrade-three-to-three-one.ts'

type Node = Record<string, unknown>

function createDocument(overrides: Node = {}): Node {
  return { openapi: '3.0.3', info: { title: 't', version: '1' }, paths: {}, ...overrides }
}

function createSchemas(schemas: Node): Node {
  return createDocument({ components: { schemas } })
}

// What `@scalar/openapi-upgrader` makes of the same document, as text so the order of the keys counts too.
function expected(document: Node): string {
  return JSON.stringify(upgradeFromThreeToThreeOne(structuredClone(document)))
}

function upgraded(document: Node): string {
  return JSON.stringify(upgradeThreeToThreeOne(document))
}

const keys = [
  ...['paths', 'webhooks', 'responses', 'content', 'headers', 'examples', 'links', 'encoding', 'variables', 'parameters', 'requestBodies'],
  ...['securitySchemes', 'pathItems', 'scopes', 'schemas', 'components', 'callbacks', 'properties', 'patternProperties', '$defs', 'definitions'],
  ...['items', 'allOf', 'anyOf', 'oneOf', 'not', 'additionalProperties', 'schema', 'contentSchema', 'example', 'default', 'const', 'enum', 'value'],
  ...['x-foo', 'x-webhooks', 'get', '200', 'application/json', 'Pet', 'nullable', 'type', 'format', '$ref', 'minimum', 'exclusiveMinimum', 'title'],
  ...['maximum', 'exclusiveMaximum', 'description', 'contentMediaType', '__proto__', 'a/b~c%'],
]
const refs = [
  '#/components/schemas/Pet',
  '#/components/schemas/Pet/allOf/0',
  '#/components/schemas/Pet/allOf/0/properties/Pet/oneOf/1',
  '#/components/schemas/Pet/anyOf/1',
  '#/components/schemas/Pet/properties/Pet/allOf/0/allOf/0',
  '#/paths/Pet/get/responses/200/content/application~1json/schema/allOf/0',
  './pet.yaml',
  '#/%zz',
]
const values: Record<string, Array<unknown>> = {
  nullable: [true, true, false],
  type: ['string', 'object', 'integer'],
  format: ['binary', 'byte', 'base64', 'date'],
  $ref: refs,
  minimum: [3, 3, true],
  maximum: [3, 3, true],
  exclusiveMinimum: [true, true, false],
  exclusiveMaximum: [true, true, false],
}

// A linear congruential generator, so every run builds the same documents.
function createRandom(seed: number): () => number {
  let state = seed

  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0

    return state / 2 ** 32
  }
}

function createRandomNode({ random, depth }: { random: () => number; depth: number }): Node {
  const pick = <T>(items: ReadonlyArray<T>): T => items[Math.floor(random() * items.length)]!
  const node: Node = {}
  const createValue = (key: string): unknown => {
    // A list of types is the one case where the upgrade differs from the package, so the documents hold none.
    if (key === 'type') return pick(values[key]!)
    if (values[key] && random() < 0.8) return pick(values[key])
    if (depth <= 0 || random() < 0.15) return pick(['text', 1])
    if (random() < 0.7) return createRandomNode({ random, depth: depth - 1 })

    return Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
      pick([createRandomNode({ random, depth: depth - 1 }), createRandomNode({ random, depth: depth - 1 }), [createRandomNode({ random, depth: 0 })], 'x']),
    )
  }
  for (let count = 1 + Math.floor(random() * 6); count > 0; count--) {
    const key = pick(keys)
    // Defined, not assigned, so `__proto__` becomes a key as it does in a parsed document.
    Object.defineProperty(node, key, { value: createValue(key), enumerable: true, writable: true, configurable: true })
  }

  return node
}

describe('upgradeThreeToThreeOne', () => {
  it('returns a document that is not OpenAPI 3.0 as passed in', () => {
    const document = createDocument({ openapi: '3.1.0', components: { schemas: { Name: { type: 'string', nullable: true } } } })

    expect(upgradeThreeToThreeOne(document)).toBe(document)
  })

  it('returns a copy and leaves the document passed in alone', () => {
    const document = createSchemas({ Name: { type: 'string', nullable: true, example: 'a' } })
    const before = structuredClone(document)

    const result = upgradeThreeToThreeOne(document)

    expect(document).toStrictEqual(before)
    expect(result).toStrictEqual(createDocument({ openapi: '3.1.1', components: { schemas: { Name: { type: ['string', 'null'], examples: ['a'] } } } }))
  })

  it('wraps a nullable `allOf` in `anyOf` and moves the refs that point into it', () => {
    const result = upgradeThreeToThreeOne(
      createSchemas({
        Owner: { nullable: true, allOf: [{ $ref: '#/components/schemas/Person' }] },
        Pet: { nullable: true, allOf: [{ type: 'object' }, { type: 'object', properties: { name: { type: 'string' } } }] },
        Name: { $ref: '#/components/schemas/Pet/allOf/1/properties/name' },
        First: { $ref: '#/components/schemas/Owner/allOf/0' },
      }),
    )

    expect((result.components as { schemas: Node }).schemas).toStrictEqual({
      Owner: { anyOf: [{ $ref: '#/components/schemas/Person' }, { type: 'null' }] },
      Pet: { anyOf: [{ allOf: [{ type: 'object' }, { type: 'object', properties: { name: { type: 'string' } } }] }, { type: 'null' }] },
      Name: { $ref: '#/components/schemas/Pet/anyOf/0/allOf/1/properties/name' },
      First: { $ref: '#/components/schemas/Owner/anyOf/0' },
    })
  })

  it('adds `null` to a list of types instead of nesting the list', () => {
    const result = upgradeThreeToThreeOne(
      createSchemas({
        Listed: { type: ['string', 'integer'], nullable: true },
        WithNull: { type: ['string', 'null'], nullable: true },
      }),
    )

    expect((result.components as { schemas: Node }).schemas).toStrictEqual({
      Listed: { type: ['string', 'integer', 'null'] },
      WithNull: { type: ['string', 'null'] },
    })
  })

  it('renames the root `x-webhooks` to `webhooks` and upgrades the schemas below it', () => {
    const result = upgradeThreeToThreeOne(
      createDocument({
        'x-webhooks': { created: { post: { requestBody: { content: { 'application/json': { schema: { type: 'string', nullable: true } } } } } } },
      }),
    )

    expect(result).not.toHaveProperty('x-webhooks')
    expect(result.webhooks).toStrictEqual({
      created: { post: { requestBody: { content: { 'application/json': { schema: { type: ['string', 'null'] } } } } } },
    })
  })

  it.each([
    {
      name: 'nullable types, refs and union members',
      document: createSchemas({
        Typed: { type: 'string', nullable: true },
        NotNullable: { type: 'string', nullable: false },
        Ref: { $ref: '#/components/schemas/Typed', nullable: true, description: 'd' },
        Union: { oneOf: [{ type: 'string' }, { nullable: true, description: 'or null' }] },
        Composed: { nullable: true, oneOf: [{ type: 'string' }], anyOf: [{ type: 'integer' }], title: 't' },
        Untyped: { nullable: true },
      }),
    },
    {
      name: 'exclusive bounds',
      document: createSchemas({
        Both: { type: 'integer', minimum: 1, exclusiveMinimum: true, maximum: 9, exclusiveMaximum: false },
        NoBound: { type: 'integer', exclusiveMinimum: true },
        Numeric: { type: 'integer', exclusiveMinimum: 2 },
      }),
    },
    {
      name: 'examples of a schema, a parameter and a media type',
      document: createDocument({
        paths: {
          '/pets': {
            get: {
              parameters: [{ name: 'limit', in: 'query', example: 1, schema: { type: 'integer', example: 2 } }],
              responses: {
                default: { description: 'ok', content: { 'application/json': { example: { id: 1 }, schema: { type: 'object', example: { id: 2 } } } } },
                '200': { description: 'ok', content: { 'application/json': { examples: { example: { value: { nullable: true, example: 1 } } } } } },
              },
            },
          },
        },
        components: {
          schemas: { Pet: { type: 'object', properties: { example: { type: 'string', example: 'a' }, examples: { type: 'string', example: 'b' } } } },
        },
      }),
    },
    {
      name: 'binary and base64 formats',
      document: createDocument({
        paths: {
          '/files': {
            post: {
              requestBody: {
                content: {
                  'application/octet-stream': { schema: { type: 'string', format: 'binary' } },
                  'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary', nullable: true } } } },
                },
              },
              responses: {},
            },
          },
        },
        components: {
          schemas: { Bytes: { type: 'string', format: 'byte' }, Encoded: { type: 'string', format: 'base64', $ref: '#/components/schemas/Bytes' } },
        },
      }),
    },
    {
      name: 'values and extensions that look like schemas',
      document: createSchemas({
        Mixed: {
          type: 'object',
          nullable: true,
          default: { type: 'string', nullable: true, example: 1 },
          enum: [{ nullable: true, exclusiveMinimum: true }],
          'x-extra': { type: 'string', nullable: true, format: 'binary' },
          properties: {
            default: { type: 'string', nullable: true },
            'x-named': { type: 'string', nullable: true },
            nullable: { type: 'boolean', nullable: true, example: false },
            matrix: { type: 'array', items: { type: 'array', items: { type: 'string', nullable: true } }, example: [[{ nullable: true }]] },
          },
        },
      }),
    },
    {
      name: 'names in maps of OpenAPI objects',
      document: createDocument({
        paths: {
          '/pets': {
            'x-internal': { nullable: true, type: 'string' },
            get: {
              responses: {
                'x-range': { nullable: true, type: 'string' },
                '200': { description: 'ok', headers: { 'x-rate': { schema: { type: 'integer', nullable: true } } } },
              },
              callbacks: {
                onEvent: {
                  '{$request.body#/url}': { post: { requestBody: { content: { 'application/json': { schema: { type: 'string', nullable: true } } } } } },
                },
              },
            },
          },
        },
        components: {
          responses: { 'x-shared': { description: 'ok', content: { 'application/json': { schema: { type: 'string', nullable: true } } } } },
          parameters: { not: { name: 'not', in: 'query', schema: { type: 'string', nullable: true } } },
          examples: { schema: { value: { type: 'string', nullable: true } } },
        },
      }),
    },
    {
      name: 'a root `x-webhooks` with a webhook named like a keyword',
      document: createDocument({
        'x-webhooks': {
          items: {
            post: {
              'x-meta': { nullable: true, type: 'string' },
              requestBody: { content: { 'application/json': { schema: { type: 'string', nullable: true } } } },
            },
          },
          created: { post: { 'x-meta': { nullable: true, type: 'string' }, parameters: [{ name: 'id', in: 'query', example: 1 }] } },
        },
      }),
    },
    {
      name: 'a root `x-ext` of bundled files',
      document: createDocument({
        'x-ext': { abc: { type: 'string', nullable: true } },
        components: { schemas: { Pet: { $ref: '#/x-ext/abc' } } },
      }),
    },
  ])('upgrades $name as `@scalar/openapi-upgrader` does', ({ document }) => {
    expect(upgraded(document)).toBe(expected(document))
  })

  it('upgrades the OpenAPI 3.0 mock as `@scalar/openapi-upgrader` does', () => {
    const document = load(readFileSync(path.resolve(import.meta.dirname, '../../mocks/openapi30.yaml'), 'utf8')) as Node

    expect(upgraded(document)).toBe(expected(document))
  })

  it('upgrades random documents as `@scalar/openapi-upgrader` does', () => {
    const random = createRandom(42)
    const documents = Array.from({ length: 400 }, () => createDocument(createRandomNode({ random, depth: 4 })))

    expect(documents.map(upgraded)).toStrictEqual(documents.map(expected))
  })
})
