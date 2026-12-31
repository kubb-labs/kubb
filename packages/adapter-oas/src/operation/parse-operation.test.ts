import type { ast } from '@kubb/kit'
import { createRefs, createSchemaParser, DEFAULT_PARSER_OPTIONS } from '@kubb/schema-json'
import { describe, expect, it } from 'vitest'
import { SCHEMA_REF_PREFIX } from '../schema/components.ts'
import { getOperations } from './operations.ts'
import { getParameters, parseOperation } from './parse-operation.ts'
import type { Document } from '../document/document.ts'

function documentWith(paths: Record<string, unknown>, components: Record<string, unknown> = {}): Document {
  return { openapi: '3.2.0', info: { title: 'Test', version: '1.0.0' }, paths, components } as Document
}

function parseOperations(document: Document): Array<ast.OperationNode> {
  const refs = createRefs({ document, schemaPrefix: SCHEMA_REF_PREFIX })
  const parseSchema = createSchemaParser({ refs, definitions: document.components?.schemas ?? {} }).parse
  return getOperations(document, refs).map((operation) => parseOperation({ operation, document, refs, options: DEFAULT_PARSER_OPTIONS, parseSchema }))
}

const responses = { '200': { description: 'OK' } }

describe('getParameters', () => {
  const limit = { name: 'limit', in: 'query', schema: { type: 'integer' } }

  it.each([
    {
      label: 'the operation parameter over a path-item one with the same name and in',
      pathParameters: [{ ...limit, description: 'path item' }],
      operationParameters: [{ ...limit, description: 'operation' }],
      expected: [{ param: { name: 'limit', in: 'query', description: 'operation' }, pointer: '#/paths/~1pets~1{petId}/get/parameters/0' }],
    },
    {
      label: 'both parameters when the name matches but in differs',
      pathParameters: [{ name: 'id', in: 'header', schema: { type: 'string' } }],
      operationParameters: [{ name: 'id', in: 'query', schema: { type: 'string' } }],
      expected: [{ param: { name: 'id', in: 'header' } }, { param: { name: 'id', in: 'query' } }],
    },
    {
      label: 'no entry for a parameter without name or in',
      pathParameters: [{ name: 'broken' }],
      operationParameters: [{ in: 'query' }],
      expected: [],
    },
  ])('returns $label', ({ pathParameters, operationParameters, expected }) => {
    const document = documentWith({ '/pets/{petId}': { parameters: pathParameters, get: { parameters: operationParameters, responses } } })
    const refs = createRefs({ document, schemaPrefix: SCHEMA_REF_PREFIX })
    const [operation] = getOperations(document, refs)

    const parameters = getParameters({ operation: operation!, refs })

    expect(parameters).toMatchObject(expected)
    expect(parameters).toHaveLength(expected.length)
  })
})

describe('parseOperation querystring', () => {
  const tags = { type: 'array', items: { type: 'string' } }

  it.each([
    {
      label: 'spreads a form-encoded object into required query parameters only where both are required',
      param: {
        name: 'q',
        in: 'querystring',
        required: true,
        content: { 'application/x-www-form-urlencoded': { schema: { type: 'object', required: ['term'], properties: { term: { type: 'string' }, tags } } } },
      },
      expected: [
        { name: 'term', in: 'query', required: true },
        { name: 'tags', in: 'query', required: false },
      ],
    },
    {
      label: 'spreads an object from a querystring schema without content',
      param: { name: 'q', in: 'querystring', schema: { type: 'object', properties: { page: { type: 'integer' } } } },
      expected: [{ name: 'page', in: 'query' }],
    },
    {
      label: 'keeps a form-encoded querystring that is not an object whole',
      param: { name: 'q', in: 'querystring', content: { 'application/x-www-form-urlencoded': { schema: { type: 'string' } } } },
      expected: [{ name: 'q', in: 'querystring', contentType: 'application/x-www-form-urlencoded' }],
    },
  ])('$label', ({ param, expected }) => {
    const [operation] = parseOperations(documentWith({ '/search': { get: { operationId: 'search', parameters: [param], responses } } }))

    expect(operation!.parameters).toMatchObject(expected)
    expect(operation!.parameters).toHaveLength(expected.length)
  })
})

describe('parseOperation keysToOmit', () => {
  const components = {
    schemas: {
      Id: { type: 'string', readOnly: true },
      Secret: { type: 'string', writeOnly: true },
      Base: { type: 'object', properties: { id: { type: 'string', readOnly: true }, createdAt: { type: 'string', readOnly: true } } },
      Pet: {
        allOf: [
          { $ref: '#/components/schemas/Base' },
          {
            type: 'object',
            properties: { name: { type: 'string' }, tag: { $ref: '#/components/schemas/Id' }, password: { $ref: '#/components/schemas/Secret' } },
          },
        ],
      },
    },
  }
  const json = (schema: unknown) => ({ content: { 'application/json': { schema } } })

  it('reads properties declared next to a schema $ref, with the target and its allOf members', () => {
    const document = documentWith(
      {
        '/pets': {
          post: {
            requestBody: json({ $ref: '#/components/schemas/Pet', properties: { draft: { type: 'string', readOnly: true } } }),
            responses: {
              '200': { description: 'OK', ...json({ $ref: '#/components/schemas/Pet', properties: { token: { type: 'string', writeOnly: true } } }) },
            },
          },
        },
      },
      components,
    )
    const [operation] = parseOperations(document)

    expect(operation?.requestBody?.content?.[0]?.keysToOmit).toStrictEqual(['id', 'createdAt', 'tag', 'draft'])
    expect(operation?.responses[0]?.content?.[0]?.keysToOmit).toStrictEqual(['password', 'token'])
  })

  it('reads a flag set next to a property $ref', () => {
    const document = documentWith(
      { '/pets': { post: { requestBody: json({ type: 'object', properties: { owner: { $ref: '#/components/schemas/Base', readOnly: true } } }), responses } } },
      components,
    )
    const [operation] = parseOperations(document)

    expect(operation?.requestBody?.content?.[0]?.keysToOmit).toStrictEqual(['owner'])
  })

  it('leaves the key out when no property has the flag', () => {
    const document = documentWith({ '/pets': { post: { requestBody: json({ type: 'object', properties: { name: { type: 'string' } } }), responses } } })
    const [operation] = parseOperations(document)

    expect(operation?.requestBody?.content?.[0]).not.toHaveProperty('keysToOmit')
  })
})

describe('parseOperation false schema', () => {
  it('reads a body whose schema is false as never, not as a body without a schema', () => {
    const content = { 'application/json': { schema: false } }
    const document = documentWith({ '/pets': { post: { requestBody: { content }, responses: { '200': { description: 'OK', content } } } } })
    const [operation] = parseOperations(document)

    expect(operation?.requestBody?.content?.[0]?.schema).toMatchObject({ type: 'never' })
    expect(operation?.responses[0]?.content?.[0]?.schema).toMatchObject({ type: 'never' })
  })
})

describe('parseOperation streams', () => {
  it('shares one node between the schema of a body and the schema of its stream', () => {
    const document = documentWith(
      { '/items': { post: { requestBody: { content: { 'application/jsonl': { itemSchema: { $ref: '#/components/schemas/Item' } } } }, responses } } },
      { schemas: { Item: { type: 'object' } } },
    )
    const [operation] = parseOperations(document)
    const content = operation?.requestBody?.content?.[0]

    expect(content?.schema).toMatchObject({ type: 'ref', optional: true })
    expect(content?.stream?.schema).toBe(content?.schema)
  })
})
