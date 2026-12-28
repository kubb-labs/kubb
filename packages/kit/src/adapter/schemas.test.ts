import { readPointer } from '@internals/utils'
import { ast, defineSchemaRule, type SchemaRule } from '@kubb/kit'
import { describe, expect, it, vi } from 'vitest'
import { createSchemas } from './schemas.ts'

type Column = { kind?: 'string' | 'integer'; fields?: Record<string, Column>; $ref?: string; maybe?: boolean }

const room: Column = { fields: { parent: { $ref: '#/tables/Room' }, size: { kind: 'integer' } } }
const light: Column = { fields: { room: { $ref: '#/tables/Room' } } }
const document = { tables: { Light: light, Room: room, Lamp: { $ref: '#/tables/Light' } }, types: { Level: { kind: 'integer' } } }

const finish = vi.fn()
const rules = [
  defineSchemaRule<Column>({ match: ({ schema }) => !!schema.maybe, convert: ({ next }) => ({ ...next(), nullable: true }) }),
  defineSchemaRule<Required<Pick<Column, '$ref'>>>({
    match: ({ schema }) => !!schema.$ref,
    convert({ schema: { $ref }, names, parse }) {
      if (!names.has($ref)) return parse({ schema: readPointer(document, $ref) })

      return ast.factory.createSchema({ type: 'ref', name: ast.ref.getName($ref), ref: $ref, targetName: names.get($ref) })
    },
  }),
  defineSchemaRule<Required<Pick<Column, 'fields'>>>({
    match: ({ schema }) => !!schema.fields,
    convert({ schema, name, parse }) {
      const properties = Object.entries(schema.fields).map(([key, field]) => ast.factory.createProperty({ name: key, schema: parse({ schema: field }) }))

      return ast.factory.createSchema({ type: 'object', primitive: 'object', name: name ?? undefined, properties })
    },
  }),
  defineSchemaRule<Column>({ match: () => true, convert: ({ schema }) => ast.factory.createSchema({ type: schema.kind ?? 'unknown' }), finish }),
] as ReadonlyArray<SchemaRule>

const setup = () => createSchemas({ document, rules })
const names = (schemas: ReturnType<typeof setup>) => schemas.finish().map(({ name }) => name)

describe('schemas.add', () => {
  it('returns a reference, and lists a schema after the ones it refers to', () => {
    const schemas = setup()
    const ref = schemas.add({ name: 'Light', schema: light, pointer: '#/tables/Light' })
    schemas.add({ name: 'Room', schema: room, pointer: '#/tables/Room' })

    expect(ref).toMatchObject({ type: 'ref', name: 'Light', schema: { type: 'object', properties: [{ schema: { type: 'ref', name: 'Room' } }] } })
    expect(schemas.finish().map(({ name, pointer }) => ({ name, pointer }))).toStrictEqual([
      { name: 'Room', pointer: '#/tables/Room' },
      { name: 'Light', pointer: '#/tables/Light' },
    ])
    expect(finish).toHaveBeenCalledOnce()
  })

  it('numbers a taken name, and points a $ref at the name its schema got', () => {
    const schemas = setup()
    schemas.add({ name: 'room', schema: { kind: 'string' } })
    schemas.add({ name: 'Room', schema: room, pointer: '#/tables/Room' })

    expect(schemas.parse({ schema: { $ref: '#/tables/Room' } })).toMatchObject({ type: 'ref', targetName: 'Room2' })
    expect(names(schemas)).toStrictEqual(['room', 'Room2'])
  })

  it('gives the same schema under the same name no second name', () => {
    const schemas = setup()
    schemas.add({ name: 'Level', schema: document.types.Level })

    expect(ast.ref.getName(schemas.add({ name: 'Level', schema: document.types.Level }))).toBe('Level')
    expect(names(schemas)).toStrictEqual(['Level'])
  })

  it('finds the name of an alias through its target', () => {
    const schemas = setup()
    schemas.add({ name: 'Light', schema: light, pointer: '#/tables/Light' })

    expect(schemas.parse({ schema: { $ref: '#/tables/Lamp' } })).toMatchObject({ type: 'ref', targetName: 'Light' })
  })

  it('takes a schema node as it is', () => {
    const schemas = setup()
    schemas.add({ name: 'Color', node: ast.factory.createSchema({ type: 'enum', enumValues: ['red'] }) })

    expect(schemas.finish()).toMatchObject([{ name: 'Color', type: 'enum', enumValues: ['red'] }])
  })
})

describe('schemas.parse', () => {
  it('tries the rules in order, and goes on with the rules after one on next', () => {
    expect(setup().parse({ schema: { kind: 'string', maybe: true } })).toMatchObject({ type: 'string', nullable: true })
  })

  it('reads a $ref to a schema that was not added in its place', () => {
    expect(setup().parse({ schema: { $ref: '#/types/Level' } })).toMatchObject({ type: 'integer' })
  })

  it('throws when no rule reads the schema', () => {
    expect(() => createSchemas({ document }).parse({ schema: {}, name: 'Pet' })).toThrow('No rule reads the schema `Pet`')
  })
})
