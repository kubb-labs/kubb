import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { createTreeChecker } from './tree-checker.ts'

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

function check(input: ast.InputNode): Array<string> {
  return createTreeChecker(input).check()
}

describe('createTreeChecker', () => {
  it('accepts a schema that references itself', () => {
    const parent = createProperty({ name: 'parent', required: false, schema: refTo('Pet') })

    expect(check(createInput({ schemas: [makeSchema({ properties: [parent] })] }))).toStrictEqual([])
  })

  it('accepts a ref to a renamed schema', () => {
    const renamed = createSchema({ type: 'ref', name: 'Pet', ref: '#/components/schemas/Pet', targetName: 'PetSchema' })
    const owner = makeSchema({ name: 'Owner', properties: [createProperty({ name: 'pet', required: true, schema: renamed })] })

    expect(check(createInput({ schemas: [makeSchema({ name: 'PetSchema' }), owner] }))).toStrictEqual([])
  })

  it('accepts a date as a value, since YAML reads one', () => {
    const born = createProperty({ name: 'born', required: true, schema: createSchema({ type: 'string', default: new Date(0) }) })

    expect(check(createInput({ schemas: [makeSchema({ properties: [born] })] }))).toStrictEqual([])
  })

  it('accepts a default value that looks like a ref', () => {
    expect(check(createInput({ schemas: [makeSchema({ default: refTo('Missing') })] }))).toStrictEqual([])
  })

  it('lists every problem', () => {
    const input = createInput({ schemas: [makeSchema({ name: undefined }), makeSchema(), makeSchema()] })

    expect(check(input)).toStrictEqual(['The schema at `schemas[0]` has no `name`.', 'Schema `Pet` is in `schemas` more than once.'])
  })

  it('reports a ref to a schema that is not in the tree', () => {
    const owner = createProperty({ name: 'owner', required: true, schema: refTo('User') })
    const response = createResponse({ statusCode: '200', schema: createSchema({ type: 'array', items: [refTo('Order')] }) })
    const input = createInput({ schemas: [makeSchema({ properties: [owner] })], operations: [makeOperation({ responses: [response] })] })

    expect(check(input)).toContainEqual(expect.stringContaining('`schemas[Pet].properties[owner].schema` references `User`, which is not in `schemas`.'))
    expect(check(input)).toContainEqual(
      expect.stringContaining('`operations[listPets].responses[0].content[0].schema.items[Order]` references `Order`, which is not in `schemas`.'),
    )
  })

  it('reports a ref without a target', () => {
    const owner = createProperty({ name: 'owner', required: true, schema: createSchema({ type: 'ref' }) })

    expect(check(createInput({ schemas: [makeSchema({ properties: [owner] })] }))).toContainEqual(
      expect.stringContaining('`schemas[Pet].properties[owner].schema` is a ref without a target.'),
    )
  })

  it('reports a parameter and a response that an operation has twice', () => {
    const limit = createParameter({ name: 'limit', in: 'query', schema: createSchema({ type: 'integer' }) })
    const ok = createResponse({ statusCode: '200' })
    const input = createInput({ operations: [makeOperation({ parameters: [limit, limit], responses: [ok, ok] })] })

    expect(check(input)).toContainEqual(expect.stringContaining('Operation `listPets` has the query parameter `limit` more than once.'))
    expect(check(input)).toContainEqual(expect.stringContaining('Operation `listPets` has the response `200` more than once.'))
  })

  it('keeps two parameters with one name in different places', () => {
    const inQuery = createParameter({ name: 'id', in: 'query', schema: createSchema({ type: 'string' }) })
    const inPath = createParameter({ name: 'id', in: 'path', schema: createSchema({ type: 'string' }) })

    expect(check(createInput({ operations: [makeOperation({ parameters: [inQuery, inPath] })] }))).toStrictEqual([])
  })

  it.each([
    ['a function', () => 'x', 'a function'],
    ['a class instance', new Map(), 'a `Map` instance'],
  ])('reports %s in the tree with its path', (_title, value, expected) => {
    const input = createInput({ schemas: [makeSchema({ extensions: { 'x-value': value } })] })

    expect(check(input)).toContainEqual(expect.stringContaining(`\`schemas[Pet].extensions.x-value\` holds ${expected}, which is not plain data.`))
  })

  it('reports a function in the schema that a ref embeds', () => {
    const embedded = makeSchema({ extensions: { 'x-value': () => 'x' } })
    const ref = createSchema({ type: 'ref', ref: '#/components/schemas/Pet', schema: embedded })
    const owner = makeSchema({ name: 'Owner', properties: [createProperty({ name: 'pet', required: true, schema: ref })] })

    expect(check(createInput({ schemas: [makeSchema(), owner] }))).toContainEqual(expect.stringContaining('holds a function, which is not plain data.'))
  })

  it('reports a schema that holds itself', () => {
    const pet = makeSchema() as ast.ObjectSchemaNode
    pet.properties.push(createProperty({ name: 'self', required: true, schema: pet }))

    expect(check(createInput({ schemas: [pet] }))).toContainEqual(expect.stringContaining('points back at a node that holds it.'))
  })
})
