import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { createRefs } from '../../refs.ts'
import { createSchemaParser } from '../../schemaParser.ts'
import type { Document, SchemaObject } from '../../types.ts'

const schemas: Record<string, SchemaObject> = {
  Pet: { type: 'object', properties: { name: { type: 'string' }, age: { type: 'integer' } } },
  Cat: { type: 'object', properties: { meow: { type: 'boolean' } } },
  Dog: { type: 'object', properties: { bark: { type: 'boolean' } } },
}
const pet = { $ref: '#/components/schemas/Pet' }
const cat = { $ref: '#/components/schemas/Cat' }
const dog = { $ref: '#/components/schemas/Dog' }

function parse(schema: SchemaObject): ast.SchemaNode {
  const document = { openapi: '3.1.0', info: { title: 'Test', version: '1.0.0' }, paths: {}, components: { schemas } } as Document
  return createSchemaParser({ refs: createRefs(document), definitions: schemas }).parse({ schema })
}

function getUnion(node: ast.SchemaNode): ast.UnionSchemaNode | null {
  const last = ast.schema.narrow(node, 'intersection')?.members?.at(-1)
  return last ? ast.schema.narrow(last, 'union') : null
}

describe('convertAllOf', () => {
  it.each<{ title: string; schema: SchemaObject }>([
    { title: 'oneOf next to one member', schema: { allOf: [pet], oneOf: [cat, dog] } },
    { title: 'anyOf next to one member', schema: { allOf: [pet], anyOf: [cat, dog] } },
    { title: 'oneOf next to two members', schema: { allOf: [pet, { description: 'A pet', minProperties: 1 }], oneOf: [cat, dog] } },
  ])('keeps $title', ({ schema }) => {
    const names = getUnion(parse(schema))?.members?.map((member) => ast.ref.getName(member))

    expect(names).toStrictEqual(['Cat', 'Dog'])
  })

  it('types a key that a union branch only requires with the schema from the allOf member', () => {
    const union = getUnion(parse({ allOf: [pet], anyOf: [{ required: ['name'] }, { required: ['age'] }] }))
    const properties = union?.members?.map((member) => ast.schema.narrow(member, 'object')?.properties.map(({ name, schema }) => [name, schema.type]))

    expect(properties).toStrictEqual([[['name', 'string']], [['age', 'integer']]])
  })
})
