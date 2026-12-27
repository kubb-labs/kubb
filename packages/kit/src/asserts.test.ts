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

function messageOf(input: ast.InputNode): string {
  try {
    assertValidInput(input)
  } catch (error) {
    if (error instanceof Diagnostics.Error) return error.diagnostic.message
    throw error
  }

  return ''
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

  it('throws KUBB_INVALID_INPUT_NODE with every problem in the message', () => {
    const input = createInput({ schemas: [makeSchema({ pointer: undefined }), makeSchema()] })

    expect(() => assertValidInput(input)).toThrow(
      expect.objectContaining({
        diagnostic: expect.objectContaining({
          code: Diagnostics.code.invalidInputNode,
          message: [
            'The adapter returned a tree that plugins cannot rely on:',
            '- Schema `Pet` is in `schemas` more than once.',
            '- Schema `Pet` has no `pointer`.',
          ].join('\n'),
        }),
      }),
    )
  })

  it('reports a schema without a name', () => {
    expect(messageOf(createInput({ schemas: [makeSchema({ name: undefined })] }))).toContain('The schema at `schemas[0]` has no `name`.')
  })

  it('reports a ref to a schema that is not in the tree', () => {
    const owner = createProperty({ name: 'owner', required: true, schema: refTo('User') })
    const response = createResponse({ statusCode: '200', schema: createSchema({ type: 'array', items: [refTo('Order')] }) })
    const message = messageOf(createInput({ schemas: [makeSchema({ properties: [owner] })], operations: [makeOperation({ responses: [response] })] }))

    expect(message).toContain('Schema `Pet` references `User`, which is not in `schemas`.')
    expect(message).toContain('Operation `listPets` references `Order`, which is not in `schemas`.')
  })

  it('reports a dangling ref that only a check uses', () => {
    const conditionals = [{ if: refTo('Condition') }]

    expect(messageOf(createInput({ schemas: [makeSchema({ conditionals })] }))).toContain('references `Condition`')
  })

  it('reports a dangling ref in a parameter, a request body and a response header', () => {
    const filter = createParameter({ name: 'filter', in: 'query', schema: refTo('Filter') })
    const trace = createParameter({ name: 'X-Trace', in: 'header', schema: refTo('Trace') })
    const requestBody = { content: [ast.factory.createContent({ contentType: 'application/json', schema: refTo('Body') })] }
    const ok = createResponse({ statusCode: '200', headers: [trace] })
    const message = messageOf(createInput({ operations: [makeOperation({ parameters: [filter], requestBody, responses: [ok] })] }))

    expect(message).toContain('references `Filter`')
    expect(message).toContain('references `Trace`')
    expect(message).toContain('references `Body`')
  })

  it('reports a parameter and a response that an operation has twice', () => {
    const limit = createParameter({ name: 'limit', in: 'query', schema: createSchema({ type: 'integer' }) })
    const ok = createResponse({ statusCode: '200' })
    const message = messageOf(createInput({ operations: [makeOperation({ parameters: [limit, limit], responses: [ok, ok] })] }))

    expect(message).toContain('Operation `listPets` has the query parameter `limit` more than once.')
    expect(message).toContain('Operation `listPets` has the response `200` more than once.')
  })

  it('keeps two parameters with one name in different places', () => {
    const inQuery = createParameter({ name: 'id', in: 'query', schema: createSchema({ type: 'string' }) })
    const inPath = createParameter({ name: 'id', in: 'path', schema: createSchema({ type: 'string' }) })

    expect(messageOf(createInput({ operations: [makeOperation({ parameters: [inQuery, inPath] })] }))).toBe('')
  })

  it('reports an operation without a pointer', () => {
    expect(messageOf(createInput({ operations: [makeOperation({ pointer: undefined })] }))).toContain('Operation `listPets` has no `pointer`.')
  })

  it.each([
    ['a function', () => 'x', 'a function'],
    ['a bigint', 1n, 'a bigint'],
    ['a class instance', new Map(), 'a `Map` instance'],
  ])('reports %s in the tree with its path', (_title, value, expected) => {
    const input = createInput({ schemas: [makeSchema({ extensions: { 'x-value': value } })] })

    expect(messageOf(input)).toContain(`\`schemas[0].extensions.x-value\` holds ${expected}, which is not plain data.`)
  })

  it('reports a node that holds itself', () => {
    const extensions: Record<string, unknown> = {}
    extensions['x-self'] = extensions

    expect(messageOf(createInput({ schemas: [makeSchema({ extensions })] }))).toContain('`schemas[0].extensions.x-self` points back at a node that holds it.')
  })

  it('lists 20 problems and counts the rest', () => {
    const schemas = Array.from({ length: 23 }, (_, index) => makeSchema({ name: `Pet${index}`, pointer: undefined }))

    expect(messageOf(createInput({ schemas }))).toContain('- Schema `Pet19` has no `pointer`.\n- and 3 more')
  })
})
