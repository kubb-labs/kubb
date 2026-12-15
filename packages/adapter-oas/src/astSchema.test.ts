import path from 'node:path'
import type { InputNode } from '@kubb/ast'
import schema from '@kubb/ast/schema.json'
import { ast } from '@kubb/kit'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { describe, expect, it } from 'vitest'
import { adapterOas } from './adapter.ts'

const ajv = new Ajv2020({ allErrors: false })
ajv.addKeyword('tsType')
ajv.addKeyword('tsGenerics')
ajv.addSchema(schema)
const validateInput = ajv.compile({ $ref: `${schema.$id}#/$defs/InputNode` })

// What Studio's `readInput` sends: a ref schema names its target, which `input.schemas` holds, without a copy.
function toWire(input: InputNode): unknown {
  return JSON.parse(
    JSON.stringify(ast.node.transform(input, { schema: (node) => (node.type === 'ref' && node.schema ? { ...node, schema: undefined } : undefined) })),
  )
}

function problems(input: InputNode): string {
  if (validateInput(toWire(input))) return ''
  return ajv.errorsText(validateInput.errors, { separator: '\n' })
}

// Reaches the fields the mock specs leave out, so a node field the schema lacks fails here.
const kitchenSink = {
  openapi: '3.1.0',
  info: {
    title: 'Kitchen sink',
    version: '1.0.0',
    summary: 'Every field the adapter maps',
    termsOfService: 'https://example.com/terms',
    contact: { name: 'Kubb', url: 'https://kubb.dev', email: 'kubb@example.com' },
    license: { name: 'MIT', identifier: 'MIT' },
  },
  externalDocs: { url: 'https://kubb.dev/docs' },
  servers: [{ url: 'https://{region}.example.com', description: 'Regional', variables: { region: { default: 'eu', enum: ['eu', 'us'] } } }],
  tags: [{ name: 'pets', description: 'Pets', externalDocs: { url: 'https://kubb.dev/pets' } }],
  'x-root': { owner: 'kubb' },
  security: [{ bearer: [] }],
  paths: {
    '/pets/{petId}': {
      servers: [{ url: 'https://uploads.example.com' }],
      parameters: [{ name: 'petId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
      get: {
        operationId: 'getPet',
        tags: ['pets'],
        summary: 'Get a pet',
        description: 'Gets one pet',
        externalDocs: { url: 'https://kubb.dev/get-pet' },
        'x-operation': true,
        security: [{ apiKey: [] }, { oauth: ['read'] }],
        parameters: [
          { name: 'fields', in: 'query', style: 'form', explode: false, allowReserved: true, schema: { type: 'array', items: { type: 'string' } } },
          { name: 'filter', in: 'query', content: { 'application/json': { schema: { type: 'object', properties: { q: { type: 'string' } } } } } },
          { name: 'X-Trace', in: 'header', deprecated: true, examples: { one: { summary: 'One', value: 'abc' } }, schema: { type: 'string' } },
          { name: 'session', in: 'cookie', allowEmptyValue: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': {
            description: 'A pet',
            headers: { 'X-Rate-Limit': { schema: { type: 'integer' } } },
            links: { owner: { operationId: 'getPet', parameters: { petId: '$response.body#/id' }, description: 'The same pet' } },
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/Pet' }, examples: { pet: { value: { id: '1' } } } },
              'application/xml': { schema: { $ref: '#/components/schemas/Pet' } },
            },
          },
          '4XX': { description: 'Client error', content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } } },
          default: { description: 'Unexpected' },
        },
      },
      put: {
        operationId: 'uploadPet',
        deprecated: true,
        requestBody: {
          description: 'The pet and its photo',
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                properties: {
                  pet: { $ref: '#/components/schemas/Pet' },
                  photo: { type: 'string', contentMediaType: 'image/png', contentEncoding: 'base64' },
                  file: { type: 'string', format: 'binary' },
                },
              },
              encoding: { pet: { contentType: 'application/json', style: 'form', explode: true } },
            },
          },
        },
        responses: { '204': { description: 'Uploaded' } },
      },
    },
    '/events': {
      get: {
        operationId: 'streamEvents',
        responses: {
          '200': {
            description: 'Events',
            content: { 'text/event-stream': { itemSchema: { type: 'object', properties: { data: { type: 'string' } } } } },
          },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Bearer token' },
      basic: { type: 'http', scheme: 'basic' },
      apiKey: { type: 'apiKey', in: 'header', name: 'X-Api-Key' },
      oauth: {
        type: 'oauth2',
        flows: { authorizationCode: { authorizationUrl: 'https://example.com/auth', tokenUrl: 'https://example.com/token', scopes: { read: 'Read pets' } } },
      },
      openId: { type: 'openIdConnect', openIdConnectUrl: 'https://example.com/.well-known/openid-configuration' },
      mtls: { type: 'mutualTLS' },
    },
    schemas: {
      Pet: {
        type: 'object',
        title: 'Pet',
        description: 'A pet',
        required: ['id', 'kind'],
        'x-entity': 'pet',
        externalDocs: { url: 'https://kubb.dev/pet' },
        properties: {
          id: { type: 'string', format: 'uuid', readOnly: true },
          kind: { $ref: '#/components/schemas/Kind' },
          name: { type: ['string', 'null'], minLength: 1, maxLength: 64, pattern: '^[a-z]+$', default: 'rex', examples: ['rex'] },
          email: { type: 'string', format: 'email' },
          homepage: { type: 'string', format: 'uri' },
          ip: { type: 'string', format: 'ipv4' },
          ip6: { type: 'string', format: 'ipv6' },
          born: { type: 'string', format: 'date' },
          fed: { type: 'string', format: 'time' },
          seen: { type: 'string', format: 'date-time' },
          age: { type: 'integer', minimum: 0, exclusiveMaximum: 100, multipleOf: 1 },
          weight: { type: 'number', exclusiveMinimum: 0 },
          big: { type: 'integer', format: 'int64' },
          alive: { type: 'boolean', deprecated: true },
          tags: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 5, uniqueItems: true, contains: { const: 'good' } },
          point: { type: 'array', prefixItems: [{ type: 'number' }, { type: 'number' }], items: false },
          labels: { type: 'object', additionalProperties: { type: 'string' }, minProperties: 1, propertyNames: { pattern: '^[a-z]+$' } },
          meta: { type: 'object', patternProperties: { '^x-': { type: 'string' } } },
          secret: { type: 'string', writeOnly: true },
          owner: { oneOf: [{ $ref: '#/components/schemas/Person' }, { $ref: '#/components/schemas/Company' }], discriminator: { propertyName: 'type' } },
          extra: { allOf: [{ $ref: '#/components/schemas/Person' }, { type: 'object', properties: { nick: { type: 'string' } } }] },
          notNull: { not: { type: 'null' } },
          anything: {},
          nothing: { type: 'null' },
          json: { type: 'string', contentMediaType: 'application/json', contentSchema: { type: 'object' } },
          parent: { $ref: '#/components/schemas/Pet' },
        },
        if: { required: ['kind'] },
        then: { required: ['name'] },
        dependentRequired: { email: ['name'] },
      },
      Kind: {
        type: 'string',
        enum: ['cat', 'dog'],
        'x-enumDescriptions': { cat: 'A cat', dog: 'A dog' },
      },
      Level: { type: 'integer', enum: [1, 2, 3], 'x-enumNames': ['Low', 'Mid', 'High'] },
      Person: { type: 'object', properties: { type: { const: 'person' }, name: { type: 'string' } }, required: ['type'] },
      Company: { type: 'object', properties: { type: { const: 'company' }, vat: { type: 'string' } }, required: ['type'] },
      Problem: { type: 'object', properties: { title: { type: 'string' } } },
    },
  },
}

describe('the AST JSON Schema', () => {
  const mocks = path.resolve(import.meta.dirname, '../mocks')

  it.each(['petStore.yaml', 'withExternalFileRef.yaml', 'withDeepExternalRef.yaml', 'withFragmentRef.yaml', 'phantom/main.yaml'])(
    'accepts what the adapter parses from %s',
    async (file) => {
      const { node } = await adapterOas({ validate: false }).parse({ type: 'path', path: path.join(mocks, file) })

      expect(problems(node)).toBe('')
    },
  )

  it('accepts what the adapter parses from a spec that uses every mapped field', async () => {
    const { node } = await adapterOas({ validate: false }).parse({ type: 'data', data: kitchenSink })

    // The spec only proves the schema where it reaches, so each schema type the adapter emits must appear.
    const schemaTypes = ast.node.collect<string>(node, { schema: (schema) => schema.type })
    const reached = ['array', 'blob', 'boolean', 'date', 'datetime', 'email', 'enum', 'integer', 'intersection', 'ipv4', 'ipv6', 'not', 'null']

    expect(schemaTypes).toEqual(expect.arrayContaining([...reached, 'number', 'object', 'ref', 'string', 'time', 'tuple', 'union', 'unknown', 'url', 'uuid']))
    expect(problems(node)).toBe('')
  })

  it('accepts the adapter output with dates as Date and integers as bigint', async () => {
    const { node } = await adapterOas({ validate: false, dateType: 'date', integerType: 'bigint' }).parse({ type: 'data', data: kitchenSink })

    expect(problems(node)).toBe('')
  })

  it('rejects a field the schema does not define', async () => {
    const { node } = await adapterOas({ validate: false }).parse({ type: 'path', path: path.join(mocks, 'petStore.yaml') })
    const wire = toWire(node) as { schemas: Array<Record<string, unknown>> }
    wire.schemas[0]!.unknownField = true

    expect(validateInput(wire)).toBe(false)
  })
})
