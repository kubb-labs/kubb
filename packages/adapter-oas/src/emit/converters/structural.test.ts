import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { createSchemaParser } from '../../schemaParser.ts'
import { createRefs } from '../../refs.ts'
import type { Document, SchemaObject } from '../../types.ts'
import type { ParserOptions } from '../../parserOptions.ts'

const document = {
  openapi: '3.1.0',
  info: { title: 'Structures', version: '1' },
  paths: {},
  components: { schemas: { Cat: { type: 'object' }, Dog: { type: 'object' } } },
} as Document
const refs = createRefs(document)

function parse(schema: SchemaObject, name: string | null = 'Pet', options: Partial<ParserOptions> = {}): ast.SchemaNode {
  return createSchemaParser({ document, refs, options }).parse({ schema, name })
}

describe('object', () => {
  it('marks required and nullable properties and names inline enums after the parent', () => {
    const node = parse({
      type: 'object',
      required: ['id'],
      properties: { id: { type: 'integer' }, status: { type: ['string', 'null'], enum: ['on', 'off', null] } },
    } as SchemaObject)

    expect(ast.schema.narrow(node, 'object')?.properties).toMatchObject([
      { name: 'id', required: true, schema: { type: 'integer' } },
      { name: 'status', required: false, schema: { type: 'enum', name: 'PetStatusEnum', nullable: true } },
    ])
  })

  it.each([
    { additionalProperties: true, expected: true },
    { additionalProperties: false, expected: false },
    { additionalProperties: {}, expected: { type: 'unknown' } },
    { additionalProperties: { type: 'string' }, expected: { type: 'string' } },
  ])('maps additionalProperties $additionalProperties', ({ additionalProperties, expected }) => {
    const node = parse({ type: 'object', additionalProperties } as SchemaObject, 'Pet', { unknownType: 'unknown' })
    expect(ast.schema.narrow(node, 'object')?.additionalProperties).toEqual(typeof expected === 'object' ? expect.objectContaining(expected) : expected)
  })

  it.each([
    { propertyNames: true, expected: { type: 'string' } },
    { propertyNames: false, expected: { type: 'never' } },
    { propertyNames: {}, expected: { type: 'string' } },
    { propertyNames: { description: 'Language code' }, expected: { type: 'string' } },
    { propertyNames: { pattern: '^[a-z]{2}$' }, expected: { type: 'string', pattern: '^[a-z]{2}$' } },
    { propertyNames: { type: 'string', maxLength: 2 }, expected: { type: 'string', max: 2 } },
    { propertyNames: { enum: ['en', 'zh'] }, expected: { type: 'enum' } },
  ])('maps propertyNames $propertyNames', ({ propertyNames, expected }) => {
    const node = parse({ type: 'object', propertyNames, additionalProperties: { type: 'string' } } as SchemaObject, 'Pet', { unknownType: 'unknown' })
    expect(ast.schema.narrow(node, 'object')?.propertyNames).toMatchObject(expected)
  })

  it.each([{ propertyNames: {} }, { propertyNames: { description: 'Language code' } }])(
    'maps propertyNames $propertyNames to a string key when emptySchemaType differs from unknownType',
    ({ propertyNames }) => {
      const node = parse({ type: 'object', propertyNames, additionalProperties: { type: 'string' } } as SchemaObject, 'Pet', {
        unknownType: 'unknown',
        emptySchemaType: 'any',
      })
      expect(ast.schema.narrow(node, 'object')?.propertyNames).toMatchObject({ type: 'string' })
    },
  )

  it('pins the discriminator property to the typed mapping keys', () => {
    const node = parse({
      type: 'object',
      properties: { code: { type: 'integer' } },
      discriminator: { propertyName: 'code', mapping: { '1': '#/components/schemas/Cat', '2': '#/components/schemas/Dog' } },
    } as SchemaObject)

    expect(ast.schema.narrow(node, 'object')?.properties?.[0]?.schema).toMatchObject({ type: 'enum', name: 'PetCodeEnum', enumValues: [1, 2] })
  })
})

describe('tuple', () => {
  it.each([
    { items: false, rest: undefined },
    { items: undefined, rest: { type: 'unknown' } },
    { items: { type: 'string' }, rest: { type: 'string' } },
  ])('sets the rest for items $items', ({ items, rest }) => {
    const node = parse({ prefixItems: [{ type: 'integer' }], ...(items !== undefined && { items }) } as SchemaObject)
    const tuple = ast.schema.narrow(node, 'tuple')!

    expect(tuple.items).toMatchObject([{ type: 'integer' }])
    if (rest) expect(tuple.rest).toMatchObject(rest)
    else expect(tuple.rest).toBeUndefined()
  })

  it.each([
    { maxItems: 2, items: [{ type: 'integer' }, { type: 'string' }], rest: undefined },
    { maxItems: 1, items: [{ type: 'integer' }], rest: undefined },
    { maxItems: 3, items: [{ type: 'integer' }, { type: 'string' }], rest: { type: 'boolean' } },
  ])('closes the tuple when maxItems $maxItems is at most the prefixItems count', ({ maxItems, items, rest }) => {
    const node = parse({ prefixItems: [{ type: 'integer' }, { type: 'string' }], items: { type: 'boolean' }, maxItems } as SchemaObject)
    const tuple = ast.schema.narrow(node, 'tuple')!

    expect(tuple.items).toMatchObject(items)
    expect(tuple.max).toBe(maxItems)
    if (rest) expect(tuple.rest).toMatchObject(rest)
    else expect(tuple.rest).toBeUndefined()
  })
})
