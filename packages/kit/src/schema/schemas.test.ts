import { ast, type Diagnostic, Diagnostics } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { createSchemas } from './schemas.ts'

const light = { type: 'object', properties: { room: { $ref: '#/components/schemas/Room' } } } as const
const document = {
  $defs: { Level: { type: 'integer' } },
  components: {
    schemas: {
      Light: light,
      Room: { type: 'object', properties: { parent: { $ref: '#/components/schemas/Room' }, openedAt: { type: 'string', format: 'date-time' } } },
    },
  },
} as const

const setup = (options: object = {}) => createSchemas({ document, options })
const names = (schemas: ReturnType<typeof setup>) => schemas.finish().map(({ name }) => name)

describe('schemas.add', () => {
  it('returns a reference, and adds the components the schema points to before it', () => {
    const schemas = setup()
    const ref = schemas.add({ name: 'Light', schema: light, pointer: '#/components/schemas/Light' })
    const nodes = schemas.finish()

    expect(ref).toMatchObject({ type: 'ref', name: 'Light', ref: '#/components/schemas/Light', schema: { type: 'object' } })
    expect(nodes.map(({ name, pointer }) => ({ name, pointer }))).toStrictEqual([
      { name: 'Room', pointer: '#/components/schemas/Room' },
      { name: 'Light', pointer: '#/components/schemas/Light' },
    ])
  })

  it('numbers a taken name, and points each reference at its own schema', () => {
    const schemas = setup()
    const own = schemas.add({ name: 'room', schema: { type: 'string' } })
    const component = schemas.parse({ schema: { $ref: '#/components/schemas/Room' } })

    expect([own, component].map((node) => ast.ref.getName(node))).toStrictEqual(['room', 'Room2'])
    expect(names(schemas)).toStrictEqual(['room', 'Room2'])
  })

  it.each([
    { title: 'the same schema under the same name', name: 'Light', schema: light, expected: 'Light' },
    { title: 'a $ref to a named schema', name: 'Payload', schema: { $ref: '#/components/schemas/Light' }, expected: 'Light' },
    { title: 'a $ref to a schema that was added from elsewhere', name: 'Payload', schema: { $ref: '#/$defs/Level' }, expected: 'level' },
  ])('gives $title no second name', ({ name, schema, expected }) => {
    const schemas = setup()
    schemas.add({ name: 'Light', schema: light })
    schemas.add({ name: 'level', schema: document.$defs.Level })
    const before = names(schemas)

    expect(ast.ref.getName(schemas.add({ name, schema }))).toBe(expected)
    expect(names(schemas)).toStrictEqual(before)
  })

  it('keeps one name for an alias that was added through its target', () => {
    const bar = { type: 'string' } as const
    const schemas = createSchemas({ document: { components: { schemas: { Foo: { $ref: '#/components/schemas/Bar' }, Bar: bar } } }, options: {} })
    schemas.add({ name: 'Foo', schema: bar })
    schemas.add({ name: 'User', schema: { type: 'array', items: { $ref: '#/components/schemas/Foo' } } })

    expect(names(schemas)).toStrictEqual(['Foo', 'User', 'Bar'])
  })

  it('keeps the names an adapter chose itself, and adds no schema on its own', () => {
    const names = new Map([['#/components/schemas/Room', 'RoomSchema']])
    const schemas = createSchemas({ document, options: {}, names })
    schemas.add({ name: 'Light', schema: light })
    schemas.add({ name: 'Lamp', schema: { $ref: '#/components/schemas/Light' } })

    expect(schemas.finish()).toMatchObject([
      { name: 'Light', properties: [{ schema: { targetName: 'RoomSchema' } }] },
      { name: 'Lamp', type: 'ref' },
    ])
  })

  it('adds a schema of `definitions` under its name when a $ref points to it', () => {
    const schemas = createSchemas({ document, options: {}, definitions: ['#/$defs'] })
    schemas.add({ name: 'Levels', schema: { type: 'array', items: { $ref: '#/$defs/Level' } } })

    expect(schemas.finish()).toMatchObject([
      { name: 'Level', pointer: '#/$defs/Level' },
      { name: 'Levels', items: [{ type: 'ref', name: 'Level' }] },
    ])
  })

  it('reads only the keywords the spec adds', () => {
    const schema = { type: 'string', maybe: true, sample: 'red' } as const
    const keywords = { nullable: ['maybe'], examples: ['sample'] }

    expect(createSchemas({ document, options: {}, keywords }).parse({ schema })).toMatchObject({ nullable: true, examples: ['red'] })
    expect(setup().parse({ schema })).toMatchObject({ nullable: undefined, examples: undefined })
  })

  it('reads an empty value as a schema that accepts everything', () => {
    const schemas = setup()
    schemas.add({ name: 'Payload', schema: null })

    expect(schemas.finish()).toMatchObject([{ name: 'Payload', type: 'unknown' }])
  })

  it('names a $ref with other keywords after itself, not after its target', () => {
    const $defs = { Base: { type: 'string' }, Fixed: { $ref: '#/$defs/Base', const: 'fixed' } }
    const schemas = createSchemas({ document: { $defs }, options: {}, definitions: ['#/$defs'] })

    expect(ast.ref.getName(schemas.parse({ schema: { $ref: '#/$defs/Fixed' } }))).toBe('Fixed')
    expect(schemas.finish()).toMatchObject([{ name: 'Fixed', enumValues: ['fixed'] }])
  })

  it('takes a schema node as it is', () => {
    const schemas = setup()
    schemas.add({ name: 'Color', node: ast.factory.createSchema({ type: 'enum', enumValues: ['red'] }) })

    expect(schemas.finish()).toMatchObject([{ name: 'Color', type: 'enum', enumValues: ['red'] }])
  })
})

describe('schemas.parse', () => {
  it('reads the options of the adapter, and keeps the default for an undefined one', () => {
    const parse = (options: object) => setup(options).parse({ schema: { type: 'string', format: 'date-time' } }).type

    expect([parse({ dateType: 'date' }), parse({ dateType: undefined })]).toStrictEqual(['date', 'datetime'])
  })

  it('reports a $ref without a target, and reads it as unknown', () => {
    const reported: Array<Diagnostic> = []
    const node = Diagnostics.scope(
      (diagnostic) => reported.push(diagnostic),
      () => createSchemas({ document: {}, options: {} }).parse({ schema: { $ref: '#/components/schemas/Missing' } }),
    )

    expect(node.type).toBe('unknown')
    expect(reported).toMatchObject([{ code: 'KUBB_REF_NOT_FOUND' }])
  })
})
