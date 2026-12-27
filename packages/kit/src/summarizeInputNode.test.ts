import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { summarizeInputNode } from './summarizeInputNode.ts'

const { createInput, createOperation, createParameter, createProperty, createResponse, createSchema } = ast.factory

function makeSchema(overrides: Partial<ast.ObjectSchemaNode> = {}): ast.SchemaNode {
  return createSchema({ type: 'object', name: 'Pet', ...overrides })
}

function makeProperty({ name = 'value', required = true, schema }: { name?: string; required?: boolean; schema: ast.SchemaNode }): ast.PropertyNode {
  return createProperty({ name, required, schema })
}

function summarizeProperty(property: ast.PropertyNode): unknown {
  return summarizeInputNode(createInput({ schemas: [makeSchema({ properties: [property] })] })).schemas.Pet
}

describe('summarizeInputNode', () => {
  it('writes a schema with only a type as that type', () => {
    expect(summarizeProperty(makeProperty({ schema: createSchema({ type: 'string' }) }))).toStrictEqual({ type: 'object', properties: { value: 'string' } })
  })

  it('writes a ref as its target and an optional property with a question mark', () => {
    const embedded = makeSchema({ description: 'The embedded schema' })
    const schema = createSchema({ type: 'ref', name: 'Pet', ref: '#/components/schemas/Pet', schema: embedded })

    expect(summarizeProperty(makeProperty({ name: 'parent', required: false, schema }))).toStrictEqual({ type: 'object', properties: { 'parent?': '$Pet' } })
  })

  it('keeps the ref of a renamed target', () => {
    const schema = createSchema({ type: 'ref', name: 'Pet', ref: '#/components/schemas/Pet', targetName: 'PetSchema' })

    expect(summarizeProperty(makeProperty({ schema }))).toStrictEqual({
      type: 'object',
      properties: { value: { ref: '#/components/schemas/Pet', name: 'Pet', targetName: 'PetSchema' } },
    })
  })

  it('shows a value that differs from the derived one, and null for one that is missing', () => {
    const property = makeProperty({ required: false, schema: createSchema({ type: 'integer', primitive: 'number' }) })
    property.schema.optional = undefined

    expect(summarizeProperty(property)).toStrictEqual({ type: 'object', properties: { 'value?': { type: 'integer', optional: null, primitive: 'number' } } })
  })

  it('leaves out the pointers and the empty lists of an operation, but not an empty auth', () => {
    const limit = createParameter({ name: 'limit', in: 'query', schema: createSchema({ type: 'integer' }) })
    const operation = createOperation({
      operationId: 'listPets',
      method: 'GET',
      path: '/pets',
      pointer: '#/paths/~1pets/get',
      tags: [],
      auth: [],
      parameters: [limit],
      responses: [createResponse({ statusCode: '200', content: [] })],
    })

    expect(summarizeInputNode(createInput({ operations: [operation] })).operations).toStrictEqual({
      listPets: {
        method: 'GET',
        path: '/pets',
        protocol: 'http',
        auth: [],
        parameters: [{ name: 'limit', in: 'query', required: false, schema: { type: 'integer', optional: true } }],
        responses: [{ statusCode: '200' }],
      },
    })
  })

  it('summarizes an operation without a method and a path', () => {
    const event = createResponse({ statusCode: 'default', description: 'A pet was added' })
    const operation = createOperation({ operationId: 'onPetAdded', responses: [event] })

    expect(summarizeInputNode(createInput({ operations: [operation] })).operations).toStrictEqual({
      onPetAdded: { responses: [{ statusCode: 'default', description: 'A pet was added' }] },
    })
  })

  it('keeps a default value as it is, even when it looks like a node', () => {
    const value = { kind: 'Schema', type: 'object', pointer: '/pets', tags: [], owner: null }
    const schema = createSchema({ type: 'object', default: value })

    expect(summarizeProperty(makeProperty({ schema }))).toMatchObject({ properties: { value: { default: value } } })
  })

  it('leaves out the pointer of a property', () => {
    const property = createProperty({ name: 'value', required: true, pointer: '#/value', schema: createSchema({ type: 'string' }) })

    expect(summarizeProperty(property)).toStrictEqual({ type: 'object', properties: { value: 'string' } })
  })

  it('keeps an optional property apart from one with a question mark in its name', () => {
    const schema = createSchema({ type: 'string' })
    const properties = [makeProperty({ name: 'x', required: false, schema }), makeProperty({ name: 'x?', schema })]

    expect(summarizeInputNode(createInput({ schemas: [makeSchema({ properties })] })).schemas.Pet).toMatchObject({
      properties: { 'x?': expect.anything(), 'x\\?': 'string' },
    })
  })

  it('throws when two properties have one name, even when only one is required', () => {
    const schema = createSchema({ type: 'string' })
    const properties = [makeProperty({ schema }), makeProperty({ required: false, schema })]

    expect(() => summarizeInputNode(createInput({ schemas: [makeSchema({ properties })] }))).toThrow('Schema `Pet` has two entries with one name')
  })
})
