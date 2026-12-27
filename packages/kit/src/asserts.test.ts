import { ast } from '@kubb/ast'
import { Diagnostics } from '@kubb/core'
import { describe, expect, it } from 'vitest'
import { assertValidConfig, assertValidInput } from './asserts.ts'

describe('assertValidConfig', () => {
  it('accepts a config with an output path and known tools', () => {
    expect(() => assertValidConfig({ output: { path: 'src/gen', format: 'auto', lint: false } })).not.toThrow()
  })

  it('throws KUBB_INVALID_CONFIG for a missing output path', () => {
    expect(() => assertValidConfig({ output: { path: '' } })).toThrow(
      expect.objectContaining({
        diagnostic: expect.objectContaining({
          code: Diagnostics.code.invalidConfig,
          message: expect.stringContaining('`output.path` is required: set it to the folder to generate into.'),
        }),
      }),
    )
  })
})

const { createInput, createOperation, createParameter, createProperty, createResponse, createSchema } = ast.factory

function makeSchema(overrides: Partial<ast.ObjectSchemaNode> = {}): ast.SchemaNode {
  return createSchema({ type: 'object', name: 'Pet', pointer: '#/components/schemas/Pet', ...overrides })
}

function makeOperation(overrides: Partial<Parameters<typeof createOperation>[0]> = {}): ast.OperationNode {
  return createOperation({ operationId: 'listPets', method: 'GET', path: '/pets', pointer: '#/paths/~1pets/get', ...overrides })
}

function refTo(name: string): ast.SchemaNode {
  return createSchema({ type: 'ref', name, ref: `#/components/schemas/${name}` })
}

describe('assertValidInput', () => {
  it('accepts an empty tree', () => {
    expect(() => assertValidInput(createInput())).not.toThrow()
  })

  it('accepts a schema that references itself', () => {
    const parent = createProperty({ name: 'parent', required: false, schema: refTo('Pet') })

    expect(() => assertValidInput(createInput({ schemas: [makeSchema({ properties: [parent] })] }))).not.toThrow()
  })

  it('accepts a ref to a renamed schema', () => {
    const renamed = createSchema({ type: 'ref', name: 'Pet', ref: '#/components/schemas/Pet', targetName: 'PetSchema' })
    const owner = makeSchema({ name: 'Owner', properties: [createProperty({ name: 'pet', required: true, schema: renamed })] })

    expect(() => assertValidInput(createInput({ schemas: [makeSchema({ name: 'PetSchema' }), owner] }))).not.toThrow()
  })

  it('accepts a date as a value, since YAML reads one', () => {
    const born = createProperty({ name: 'born', required: true, schema: createSchema({ type: 'string', default: new Date(0) }) })

    expect(() => assertValidInput(createInput({ schemas: [makeSchema({ properties: [born] })] }))).not.toThrow()
  })

  it('accepts a default value that looks like a ref', () => {
    expect(() => assertValidInput(createInput({ schemas: [makeSchema({ default: refTo('Missing') })] }))).not.toThrow()
  })

  it('accepts a default value whose items have an object as name', () => {
    expect(() => assertValidInput(createInput({ schemas: [makeSchema({ default: [{ name: { toString: null } }] })] }))).not.toThrow()
  })

  it('throws KUBB_INVALID_INPUT_NODE with every problem in the message', () => {
    const input = createInput({ schemas: [makeSchema({ name: undefined }), makeSchema(), makeSchema()] })

    expect(() => assertValidInput(input)).toThrow(
      expect.objectContaining({
        diagnostic: expect.objectContaining({
          code: Diagnostics.code.invalidInputNode,
          message: [
            'The adapter returned a tree that plugins cannot rely on:',
            '- The schema at `schemas[0]` has no `name`.',
            '- Schema `Pet` is in `schemas` more than once.',
          ].join('\n'),
        }),
      }),
    )
  })

  it('reports a schema without a name', () => {
    expect(() => assertValidInput(createInput({ schemas: [makeSchema({ name: undefined })] }))).toThrow('The schema at `schemas[0]` has no `name`.')
  })

  it('reports a ref to a schema that is not in the tree', () => {
    const owner = createProperty({ name: 'owner', required: true, schema: refTo('User') })
    const response = createResponse({ statusCode: '200', schema: createSchema({ type: 'array', items: [refTo('Order')] }) })
    const input = createInput({ schemas: [makeSchema({ properties: [owner] })], operations: [makeOperation({ responses: [response] })] })

    expect(() => assertValidInput(input)).toThrow('`schemas[Pet].properties[owner].schema` references `User`, which is not in `schemas`.')
    expect(() => assertValidInput(input)).toThrow(
      '`operations[listPets].responses[0].content[0].schema.items[Order]` references `Order`, which is not in `schemas`.',
    )
  })

  it('names the position of an owner without a name', () => {
    const owner = createProperty({ name: 'owner', required: true, schema: refTo('User') })
    const input = createInput({ schemas: [makeSchema({ name: undefined, properties: [owner] })] })

    expect(() => assertValidInput(input)).toThrow('`schemas[0].properties[owner].schema` references `User`, which is not in `schemas`.')
  })

  it('reports a dangling ref in a schema that is also a default value', () => {
    const shared = makeSchema({ name: 'Shared', properties: [createProperty({ name: 'owner', required: true, schema: refTo('User') })] })

    expect(() => assertValidInput(createInput({ schemas: [makeSchema({ default: shared }), shared] }))).toThrow('references `User`, which is not in `schemas`.')
  })

  it('reports a ref without a target', () => {
    const owner = createProperty({ name: 'owner', required: true, schema: createSchema({ type: 'ref' }) })

    expect(() => assertValidInput(createInput({ schemas: [makeSchema({ properties: [owner] })] }))).toThrow(
      '`schemas[Pet].properties[owner].schema` is a ref without a target.',
    )
  })

  it.each<[string, ast.SchemaNode]>([
    ['conditionals', makeSchema({ conditionals: [{ if: refTo('Missing') }] })],
    ['contains', createSchema({ type: 'array', name: 'Pet', contains: { schema: refTo('Missing'), min: 0 } })],
    ['content', createSchema({ type: 'string', name: 'Pet', content: { mediaType: 'application/xml', schema: refTo('Missing') } })],
    ['patternProperties', makeSchema({ patternProperties: { default: refTo('Missing') } })],
    ['memberOf', createSchema({ type: 'enum', name: 'Pet', enumValues: ['cat'], memberOf: refTo('Missing') as ast.RefSchemaNode })],
  ])('reports a dangling ref in %s', (_field, schema) => {
    expect(() => assertValidInput(createInput({ schemas: [schema] }))).toThrow('references `Missing`, which is not in `schemas`.')
  })

  it('reports a ref that changes after a first check', () => {
    const ref = createSchema({ type: 'ref', ref: '#/components/schemas/Pet' }) as ast.RefSchemaNode
    const input = createInput({ schemas: [makeSchema({ properties: [createProperty({ name: 'parent', required: true, schema: ref })] })] })
    assertValidInput(input)
    const [property] = (input.schemas[0] as ast.ObjectSchemaNode).properties
    ;(property!.schema as ast.RefSchemaNode).ref = '#/components/schemas/Missing'

    expect(() => assertValidInput(input)).toThrow('references `Missing`, which is not in `schemas`.')
  })

  it('reports a dangling ref in a parameter, a request body and a response header', () => {
    const filter = createParameter({ name: 'filter', in: 'query', schema: refTo('Filter') })
    const trace = createParameter({ name: 'X-Trace', in: 'header', schema: refTo('Trace') })
    const requestBody = { content: [ast.factory.createContent({ contentType: 'application/json', schema: refTo('Body') })] }
    const ok = createResponse({ statusCode: '200', headers: [trace] })
    const input = createInput({ operations: [makeOperation({ parameters: [filter], requestBody, responses: [ok] })] })

    expect(() => assertValidInput(input)).toThrow('references `Filter`')
    expect(() => assertValidInput(input)).toThrow('references `Trace`')
    expect(() => assertValidInput(input)).toThrow('references `Body`')
  })

  it('reports a parameter and a response that an operation has twice', () => {
    const limit = createParameter({ name: 'limit', in: 'query', schema: createSchema({ type: 'integer' }) })
    const ok = createResponse({ statusCode: '200' })
    const input = createInput({ operations: [makeOperation({ parameters: [limit, limit], responses: [ok, ok] })] })

    expect(() => assertValidInput(input)).toThrow('Operation `listPets` has the query parameter `limit` more than once.')
    expect(() => assertValidInput(input)).toThrow('Operation `listPets` has the response `200` more than once.')
  })

  it('keeps two parameters with one name in different places', () => {
    const inQuery = createParameter({ name: 'id', in: 'query', schema: createSchema({ type: 'string' }) })
    const inPath = createParameter({ name: 'id', in: 'path', schema: createSchema({ type: 'string' }) })

    expect(() => assertValidInput(createInput({ operations: [makeOperation({ parameters: [inQuery, inPath] })] }))).not.toThrow()
  })

  it('accepts a tree without pointers, since an adapter may read no document', () => {
    const input = createInput({ schemas: [makeSchema({ pointer: undefined })], operations: [makeOperation({ pointer: undefined })] })

    expect(() => assertValidInput(input)).not.toThrow()
  })

  it.each([
    ['a function', () => 'x', 'a function'],
    ['a bigint', 1n, 'a bigint'],
    ['a class instance', new Map(), 'a `Map` instance'],
  ])('reports %s in the tree with its path', (_title, value, expected) => {
    const input = createInput({ schemas: [makeSchema({ extensions: { 'x-value': value } })] })

    expect(() => assertValidInput(input)).toThrow(`\`schemas[Pet].extensions.x-value\` holds ${expected}, which is not plain data.`)
  })

  it('reports a function in the schema that a ref embeds', () => {
    const embedded = makeSchema({ extensions: { 'x-value': () => 'x' } })
    const ref = createSchema({ type: 'ref', ref: '#/components/schemas/Pet', schema: embedded })
    const owner = makeSchema({ name: 'Owner', properties: [createProperty({ name: 'pet', required: true, schema: ref })] })

    expect(() => assertValidInput(createInput({ schemas: [makeSchema(), owner] }))).toThrow('holds a function, which is not plain data.')
  })

  it('reports a schema that holds itself', () => {
    const pet = makeSchema() as ast.ObjectSchemaNode
    pet.properties.push(createProperty({ name: 'self', required: true, schema: pet }))

    expect(() => assertValidInput(createInput({ schemas: [pet] }))).toThrow('points back at a node that holds it.')
  })

  it('lists 20 problems and counts the rest', () => {
    const schemas = Array.from({ length: 23 }, () => makeSchema({ name: undefined }))

    expect(() => assertValidInput(createInput({ schemas }))).toThrow('- The schema at `schemas[19]` has no `name`.\n- and 3 more')
  })
})
