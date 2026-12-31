import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { createTreeChecker, snapshotTree } from './testing.ts'

const { createInput, createOperation, createParameter, createProperty, createResponse, createSchema } = ast.factory

function makeSchema(overrides: Partial<ast.ObjectSchemaNode> = {}): ast.SchemaNode {
  return createSchema({ type: 'object', name: 'Pet', ...overrides })
}

function makeProperty({ name = 'value', required = true, schema }: { name?: string; required?: boolean; schema: ast.SchemaNode }): ast.PropertyNode {
  return createProperty({ name, required, schema })
}

function snapshotProperty(property: ast.PropertyNode): unknown {
  return snapshotTree(createInput({ schemas: [makeSchema({ properties: [property] })] })).schemas.Pet
}

function makeLocatedSchema(overrides: Partial<ast.ObjectSchemaNode> = {}): ast.SchemaNode {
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

describe('snapshotTree', () => {
  it('writes a ref as its target and an optional property with a question mark', () => {
    const embedded = makeSchema({ description: 'The embedded schema' })
    const schema = createSchema({ type: 'ref', name: 'Pet', ref: '#/components/schemas/Pet', schema: embedded })

    expect(snapshotProperty(makeProperty({ name: 'parent', required: false, schema }))).toStrictEqual({ type: 'object', properties: { 'parent?': '$Pet' } })
  })

  it('keeps the ref of a renamed target', () => {
    const schema = createSchema({ type: 'ref', name: 'Pet', ref: '#/components/schemas/Pet', targetName: 'PetSchema' })

    expect(snapshotProperty(makeProperty({ schema }))).toStrictEqual({
      type: 'object',
      properties: { value: { ref: '#/components/schemas/Pet', name: 'Pet', targetName: 'PetSchema' } },
    })
  })

  it('shows a value that differs from the derived one, and null for one that is missing', () => {
    const property = makeProperty({ required: false, schema: createSchema({ type: 'integer', primitive: 'number' }) })
    property.schema.optional = undefined

    expect(snapshotProperty(property)).toStrictEqual({ type: 'object', properties: { 'value?': { type: 'integer', optional: null, primitive: 'number' } } })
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

    expect(snapshotTree(createInput({ operations: [operation] })).operations).toStrictEqual({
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

  it('keeps a default value as it is, even when it looks like a node', () => {
    const value = { kind: 'Schema', type: 'object', pointer: '/pets', tags: [], owner: null }
    const schema = createSchema({ type: 'object', default: value })

    expect(snapshotProperty(makeProperty({ schema }))).toMatchObject({ properties: { value: { default: value } } })
  })

  it('leaves out the pointer of a property', () => {
    const property = createProperty({ name: 'value', required: true, pointer: '#/value', schema: createSchema({ type: 'string' }) })

    expect(snapshotProperty(property)).toStrictEqual({ type: 'object', properties: { value: 'string' } })
  })

  it('keeps an optional property apart from one with a question mark in its name', () => {
    const schema = createSchema({ type: 'string' })
    const properties = [makeProperty({ name: 'x', required: false, schema }), makeProperty({ name: 'x?', schema })]

    expect(snapshotTree(createInput({ schemas: [makeSchema({ properties })] })).schemas.Pet).toMatchObject({
      properties: { 'x?': expect.anything(), 'x\\?': 'string' },
    })
  })

  it('throws when two properties have one name, even when only one is required', () => {
    const schema = createSchema({ type: 'string' })
    const properties = [makeProperty({ schema }), makeProperty({ required: false, schema })]

    expect(() => snapshotTree(createInput({ schemas: [makeSchema({ properties })] }))).toThrow('Schema `Pet` has two entries with one name')
  })
})

describe('createTreeChecker', () => {
  it('accepts a schema that references itself', () => {
    const parent = createProperty({ name: 'parent', required: false, schema: refTo('Pet') })

    expect(check(createInput({ schemas: [makeLocatedSchema({ properties: [parent] })] }))).toStrictEqual([])
  })

  it('accepts a ref to a renamed schema', () => {
    const renamed = createSchema({ type: 'ref', name: 'Pet', ref: '#/components/schemas/Pet', targetName: 'PetSchema' })
    const owner = makeLocatedSchema({ name: 'Owner', properties: [createProperty({ name: 'pet', required: true, schema: renamed })] })

    expect(check(createInput({ schemas: [makeLocatedSchema({ name: 'PetSchema' }), owner] }))).toStrictEqual([])
  })

  it('accepts a date as a value, since YAML reads one', () => {
    const born = createProperty({ name: 'born', required: true, schema: createSchema({ type: 'string', default: new Date(0) }) })

    expect(check(createInput({ schemas: [makeLocatedSchema({ properties: [born] })] }))).toStrictEqual([])
  })

  it('accepts a default value that looks like a ref', () => {
    expect(check(createInput({ schemas: [makeLocatedSchema({ default: refTo('Missing') })] }))).toStrictEqual([])
  })

  it('lists every problem', () => {
    const input = createInput({ schemas: [makeLocatedSchema({ name: undefined }), makeLocatedSchema(), makeLocatedSchema()] })

    expect(check(input)).toStrictEqual(['The schema at `schemas[0]` has no `name`.', 'Schema `Pet` is in `schemas` more than once.'])
  })

  it('reports a ref to a schema that is not in the tree', () => {
    const owner = createProperty({ name: 'owner', required: true, schema: refTo('User') })
    const response = createResponse({ statusCode: '200', schema: createSchema({ type: 'array', items: [refTo('Order')] }) })
    const input = createInput({ schemas: [makeLocatedSchema({ properties: [owner] })], operations: [makeOperation({ responses: [response] })] })

    expect(check(input)).toContainEqual(expect.stringContaining('`schemas[Pet].properties[owner].schema` references `User`, which is not in `schemas`.'))
    expect(check(input)).toContainEqual(
      expect.stringContaining('`operations[listPets].responses[0].content[0].schema.items[Order]` references `Order`, which is not in `schemas`.'),
    )
  })

  it('reports a ref without a target', () => {
    const owner = createProperty({ name: 'owner', required: true, schema: createSchema({ type: 'ref' }) })

    expect(check(createInput({ schemas: [makeLocatedSchema({ properties: [owner] })] }))).toContainEqual(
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
    const input = createInput({ schemas: [makeLocatedSchema({ extensions: { 'x-value': value } })] })

    expect(check(input)).toContainEqual(expect.stringContaining(`\`schemas[Pet].extensions.x-value\` holds ${expected}, which is not plain data.`))
  })

  it('reports a function in the schema that a ref embeds', () => {
    const embedded = makeLocatedSchema({ extensions: { 'x-value': () => 'x' } })
    const ref = createSchema({ type: 'ref', ref: '#/components/schemas/Pet', schema: embedded })
    const owner = makeLocatedSchema({ name: 'Owner', properties: [createProperty({ name: 'pet', required: true, schema: ref })] })

    expect(check(createInput({ schemas: [makeLocatedSchema(), owner] }))).toContainEqual(expect.stringContaining('holds a function, which is not plain data.'))
  })

  it('reports a schema that holds itself', () => {
    const pet = makeLocatedSchema() as ast.ObjectSchemaNode
    pet.properties.push(createProperty({ name: 'self', required: true, schema: pet }))

    expect(check(createInput({ schemas: [pet] }))).toContainEqual(expect.stringContaining('points back at a node that holds it.'))
  })
})
