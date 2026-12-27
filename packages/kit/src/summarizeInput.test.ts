import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { summarizeInput } from './summarizeInput.ts'

const { createInput, createOperation, createParameter, createProperty, createResponse, createSchema } = ast.factory

function makeSchema(overrides: Partial<ast.ObjectSchemaNode> = {}): ast.SchemaNode {
  return createSchema({ type: 'object', name: 'Pet', ...overrides })
}

function makeProperty({ name = 'value', required = true, schema }: { name?: string; required?: boolean; schema: ast.SchemaNode }): ast.PropertyNode {
  return createProperty({ name, required, schema })
}

function summarizeProperty(property: ast.PropertyNode): unknown {
  return summarizeInput(createInput({ schemas: [makeSchema({ properties: [property] })] })).schemas.Pet
}

describe('summarizeInput', () => {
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

  it('works without pointers and keeps the pointer of an operation', () => {
    const limit = createParameter({ name: 'limit', in: 'query', schema: createSchema({ type: 'integer' }) })
    const operation = createOperation({
      operationId: 'listPets',
      method: 'GET',
      path: '/pets',
      pointer: '#/paths/~1pets/get',
      parameters: [limit],
      responses: [createResponse({ statusCode: '200' })],
    })

    expect(summarizeInput(createInput({ operations: [operation] })).operations).toMatchObject({
      listPets: {
        method: 'GET',
        path: '/pets',
        pointer: '#/paths/~1pets/get',
        parameters: [{ name: 'limit', in: 'query' }],
        responses: [{ statusCode: '200' }],
      },
    })
  })

  it('throws when two properties have one name', () => {
    const property = makeProperty({ schema: createSchema({ type: 'string' }) })

    expect(() => summarizeInput(createInput({ schemas: [makeSchema({ properties: [property, property] })] }))).toThrow(
      'Schema `Pet` has two entries with one name',
    )
  })
})
