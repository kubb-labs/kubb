import { ast } from '@kubb/ast'
import { describe, expect, it } from 'vitest'
import { assertTree } from '../asserts.ts'
import { linkTree } from './link.ts'

const { createInput, createOperation, createParameter, createProperty, createSchema } = ast.factory

function makeSchema(overrides: Partial<ast.ObjectSchemaNode> & { name: string }): ast.SchemaNode {
  return createSchema({ type: 'object', pointer: `#/components/schemas/${overrides.name}`, ...overrides })
}

function refTo(name: string, overrides: Partial<ast.RefSchemaNode> = {}): ast.RefSchemaNode {
  return createSchema({ type: 'ref', name, ref: `#/components/schemas/${name}`, ...overrides })
}

function makeAlias({ name, target }: { name: string; target: string }): ast.SchemaNode {
  return refTo(target, { name, pointer: `#/components/schemas/${name}` })
}

function propertyTo(name: string, overrides: Partial<ast.RefSchemaNode> = {}): ast.PropertyNode {
  return createProperty({ name: name.toLowerCase(), required: true, schema: refTo(name, overrides) })
}

function makeOperation(schema: ast.SchemaNode): ast.OperationNode {
  const parameters = [createParameter({ name: 'filter', in: 'query', required: false, schema })]

  return createOperation({ operationId: 'listPets', method: 'GET', path: '/pets', pointer: '#/paths/~1pets/get', parameters })
}

function namesOf(schemas: Array<ast.SchemaNode>): Array<ast.SchemaNode['name']> {
  return schemas.map(({ name }) => name)
}

describe('linkTree', () => {
  it('returns the same nodes for a tree that needs no repair', () => {
    const tag = makeSchema({ name: 'Tag' })
    const pet = makeSchema({ name: 'Pet', properties: [propertyTo('Tag')] })
    const operation = makeOperation(refTo('Pet'))

    const linked = linkTree({ schemas: [tag, pet], operations: [operation] })

    expect(linked.problems).toStrictEqual([])
    expect(linked.schemas[0]).toBe(tag)
    expect(linked.schemas[1]).toBe(pet)
    expect(linked.operations[0]).toBe(operation)
  })

  it('puts each schema after the ones it references', () => {
    const order = makeSchema({ name: 'Order', properties: [propertyTo('Pet'), propertyTo('User')] })
    const pet = makeSchema({ name: 'Pet', properties: [propertyTo('Tag')] })

    const { schemas } = linkTree({ schemas: [order, makeSchema({ name: 'User' }), pet, makeSchema({ name: 'Tag' })], operations: [] })

    expect(namesOf(schemas)).toStrictEqual(['Tag', 'Pet', 'User', 'Order'])
  })

  it('ends a loop at the schema that comes first', () => {
    const pet = makeSchema({ name: 'Pet', properties: [propertyTo('Owner')] })
    const owner = makeSchema({ name: 'Owner', properties: [propertyTo('Pet')] })

    const { schemas, problems } = linkTree({ schemas: [pet, owner], operations: [] })

    expect(namesOf(schemas)).toStrictEqual(['Owner', 'Pet'])
    expect(problems).toStrictEqual([])
  })

  it('sorts a ref chain that is too long for the call stack', () => {
    const last = 20_000
    const chain = Array.from({ length: last }, (_, index) => makeSchema({ name: `S${index}`, properties: [propertyTo(`S${index + 1}`)] }))

    const { schemas } = linkTree({ schemas: [...chain, makeSchema({ name: `S${last}` })], operations: [] })

    expect(schemas[0]?.name).toBe(`S${last}`)
    expect(schemas.at(-1)?.name).toBe('S0')
  })

  it('resolves a ref without a target to unknown and reports where the ref is', () => {
    const lost = propertyTo('Nope', { description: 'A lost ref', nullable: true, pointer: '#/components/schemas/Pet/properties/nope' })
    const pet = makeSchema({ name: 'Pet', properties: [lost] })

    const { schemas, problems } = linkTree({ schemas: [pet], operations: [] })

    expect(ast.schema.narrow(schemas[0], 'object')?.properties[0]?.schema).toEqual({
      kind: 'Schema',
      type: 'unknown',
      primitive: 'unknown',
      description: 'A lost ref',
      nullable: true,
      pointer: '#/components/schemas/Pet/properties/nope',
    })
    expect(problems).toStrictEqual([
      {
        code: 'KUBB_REF_NOT_FOUND',
        severity: 'error',
        message: 'Could not find a definition for #/components/schemas/Nope.',
        help: 'Add the definition to the spec, or fix the `$ref`.',
        location: { kind: 'schema', pointer: '#/components/schemas/Pet/properties/nope', ref: '#/components/schemas/Nope' },
      },
    ])
  })

  it('reports a ref without a pointer at the operation that holds it', () => {
    const { problems } = linkTree({ schemas: [], operations: [makeOperation(refTo('Nope'))] })

    expect(problems).toMatchObject([{ code: 'KUBB_REF_NOT_FOUND', location: { pointer: '#/paths/~1pets/get' } }])
  })

  it('keeps the name of a schema that is a ref without a target', () => {
    const { schemas } = linkTree({ schemas: [makeAlias({ name: 'Pet', target: 'Nope' })], operations: [] })

    expect(schemas).toMatchObject([{ name: 'Pet', type: 'unknown' }])
  })

  it('repairs a ref in a check, where visitors do not look', () => {
    const conditionals = [{ if: createSchema({ type: 'unknown' }), then: refTo('Nope') }]

    const { schemas, problems } = linkTree({ schemas: [makeSchema({ name: 'Pet', conditionals })], operations: [] })

    expect(problems).toHaveLength(1)
    expect(schemas).toMatchObject([{ conditionals: [{ then: { type: 'unknown' } }] }])
  })

  it('repairs a schema that a ref embeds, and reports its problem once', () => {
    const pet = makeSchema({ name: 'Pet', properties: [propertyTo('Nope')] })
    const copy = makeSchema({ name: 'Pet', properties: [propertyTo('Nope')] })
    const owner = makeSchema({ name: 'Owner', properties: [propertyTo('Pet', { schema: copy })] })

    const { schemas, operations, problems } = linkTree({ schemas: [owner, pet], operations: [] })

    expect(problems).toHaveLength(1)
    expect(() => assertTree(createInput({ schemas, operations }))).not.toThrow()
  })

  it('leaves data copied from the spec as it is', () => {
    const extensions = { 'x-node': refTo('Nope') }

    const { schemas, problems } = linkTree({ schemas: [makeSchema({ name: 'Pet', extensions })], operations: [] })

    expect(problems).toStrictEqual([])
    expect(schemas[0]?.extensions).toBe(extensions)
  })

  it('keeps a schema that is only a ref to another schema', () => {
    const alias = makeAlias({ name: 'Animal', target: 'Pet' })

    const { schemas, problems } = linkTree({ schemas: [alias, makeSchema({ name: 'Pet' })], operations: [] })

    expect(problems).toStrictEqual([])
    expect(schemas[1]).toBe(alias)
  })

  it('resolves schemas that only reference each other to unknown', () => {
    const loop = [makeAlias({ name: 'A', target: 'B' }), makeAlias({ name: 'B', target: 'A' })]

    const { schemas, problems } = linkTree({ schemas: [makeAlias({ name: 'Outside', target: 'A' }), ...loop], operations: [] })

    expect(schemas).toMatchObject([
      { name: 'A', type: 'unknown', pointer: '#/components/schemas/A' },
      { name: 'Outside', type: 'ref' },
      { name: 'B', type: 'unknown' },
    ])
    expect(problems).toMatchObject([
      { code: 'KUBB_ALIAS_CYCLE', severity: 'warning', location: { pointer: '#/components/schemas/A' } },
      { code: 'KUBB_ALIAS_CYCLE', severity: 'warning', location: { pointer: '#/components/schemas/B' } },
    ])
  })

  it('numbers a name that is taken and points its refs at the new name', () => {
    const schemas = [
      makeSchema({ name: 'user_account', pointer: '#/tables/user_account' }),
      makeSchema({ name: 'UserAccount', pointer: '#/views/UserAccount' }),
      makeSchema({ name: 'UserAccount2', pointer: '#/tables/UserAccount2' }),
    ]

    const linked = linkTree({ schemas, operations: [makeOperation(refTo('UserAccount', { ref: '#/views/UserAccount' }))] })

    expect(namesOf(linked.schemas)).toStrictEqual(['user_account', 'UserAccount3', 'UserAccount2'])
    expect(linked.operations[0]?.parameters[0]?.schema).toMatchObject({ type: 'ref', targetName: 'UserAccount3' })
    expect(linked.problems).toStrictEqual([])
  })

  it('returns a tree that plugins can rely on', () => {
    const schemas = [
      makeSchema({ name: 'Pet', properties: [propertyTo('Nope'), propertyTo('Tag')] }),
      makeSchema({ name: 'Pet', pointer: '#/components/responses/Pet' }),
      makeAlias({ name: 'Tag', target: 'Tag' }),
    ]
    const operations = [makeOperation(refTo('Pet', { ref: '#/components/responses/Pet' }))]
    const linked = linkTree({ schemas, operations })

    expect(() => assertTree(createInput({ schemas, operations }))).toThrow()
    expect(() => assertTree(createInput({ schemas: linked.schemas, operations: linked.operations }))).not.toThrow()
  })
})
