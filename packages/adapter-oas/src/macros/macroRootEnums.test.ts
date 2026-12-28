import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { macroRootEnums } from './macroRootEnums.ts'

const { createProperty, createSchema } = ast.factory

function stringEnum(values: Array<string>, name?: string): ast.SchemaNode {
  return createSchema({ type: 'enum', primitive: 'string', enumValues: values, name } as ast.CreateSchemaInput)
}

function objectWith(name: string, propName: string, schema: ast.SchemaNode): ast.SchemaNode {
  return createSchema({ type: 'object', name, properties: [createProperty({ name: propName, schema })] })
}

describe('macroRootEnums', () => {
  it('leaves a tree with only top-level enums alone', () => {
    const input = ast.factory.createInput({ schemas: [stringEnum(['active', 'inactive'], 'Status')] })

    expect(ast.macro.apply(input, [macroRootEnums])).toBe(input)
  })

  it('escapes the name in the ref', () => {
    const { schemas } = ast.macro.apply(ast.factory.createInput({ schemas: [objectWith('Pet', 'status', stringEnum(['active'], 'a/b'))] }), [macroRootEnums])
    const status = ast.schema.narrow(schemas[1], 'object')?.properties[0]?.schema

    expect(ast.ref.getName(ast.schema.narrow(status, 'ref')!.ref!)).toBe('a/b')
  })

  it('moves an enum to the top level once and refers to it from each place', () => {
    const pet = objectWith('Pet', 'status', stringEnum(['active', 'inactive'], 'PetStatusEnum'))
    const order = objectWith('Order', 'status', stringEnum(['active', 'inactive'], 'PetStatusEnum'))
    const { schemas } = ast.macro.apply(ast.factory.createInput({ schemas: [pet, order] }), [macroRootEnums])

    expect(schemas.map((schema) => schema.name)).toStrictEqual(['PetStatusEnum', 'Pet', 'Order'])
    expect(schemas.slice(1).map((schema) => ast.schema.narrow(schema, 'object')?.properties[0]?.schema)).toMatchObject([
      { type: 'ref', ref: '#/components/schemas/PetStatusEnum' },
      { type: 'ref', ref: '#/components/schemas/PetStatusEnum' },
    ])
  })
})
