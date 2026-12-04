import { ast, type Diagnostic, Diagnostics } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { collectInlineEnums, refPromotedEnums } from './promoteEnums.ts'

const { createProperty, createSchema } = ast.factory

function stringEnum(values: Array<string>, name?: string): ast.SchemaNode {
  return createSchema({ type: 'enum', primitive: 'string', enumValues: values, name } as ast.CreateSchemaInput)
}

function objectWith(name: string, propName: string, schema: ast.SchemaNode): ast.SchemaNode {
  return createSchema({ type: 'object', name, properties: [createProperty({ name: propName, schema })] })
}

describe('collectInlineEnums', () => {
  it('skips a top-level enum component', () => {
    const status = stringEnum(['active', 'inactive'], 'Status')

    expect(collectInlineEnums([status], new Set(['Status'])).size).toBe(0)
  })

  it('keeps one definition per name', () => {
    const pet = objectWith('Pet', 'status', stringEnum(['active', 'inactive'], 'PetStatusEnum'))
    const order = objectWith('Order', 'status', stringEnum(['active', 'inactive'], 'PetStatusEnum'))

    expect(collectInlineEnums([pet, order], new Set(['Pet', 'Order'])).size).toBe(1)
  })

  it('keeps an enum with the same name and other values inline, and warns', () => {
    const pet = objectWith('Pet', 'status', stringEnum(['active', 'inactive'], 'PetStatusEnum'))
    const order = objectWith('Order', 'status', {
      ...stringEnum(['placed', 'shipped'], 'PetStatusEnum'),
      pointer: '#/components/schemas/Order/properties/status',
    })
    const reported: Array<Diagnostic> = []

    const promoted = Diagnostics.scope(
      (diagnostic) => reported.push(diagnostic),
      () => collectInlineEnums([pet, order], new Set(['Pet', 'Order'])),
    )

    expect(promoted.get('PetStatusEnum')).toMatchObject({ enumValues: ['active', 'inactive'] })
    expect(reported).toMatchObject([{ severity: 'warning', location: { kind: 'schema', pointer: '#/components/schemas/Order/properties/status' } }])
    expect(refPromotedEnums(pet, promoted)).toMatchObject({ properties: [{ schema: { type: 'ref', name: 'PetStatusEnum' } }] })
    expect(refPromotedEnums(order, promoted)).toMatchObject({ properties: [{ schema: { type: 'enum', enumValues: ['placed', 'shipped'] } }] })
  })
})
