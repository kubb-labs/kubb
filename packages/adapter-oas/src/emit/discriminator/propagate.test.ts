import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { buildDiscriminatorChildMap, patchDiscriminatorNode } from './propagate.ts'

function refSchema(name: string) {
  return ast.factory.createSchema({ type: 'ref', name, ref: `#/components/schemas/${name}` })
}

function enumSchema(values: Array<string>) {
  return ast.factory.createSchema({ type: 'enum', primitive: 'string', enumValues: values })
}

function objectSchema(props: Array<{ name: string; schema: ast.SchemaNode }>) {
  return ast.factory.createSchema({
    type: 'object',
    properties: props.map((p) => ast.factory.createProperty({ name: p.name, required: true, schema: p.schema })),
  })
}

describe('buildDiscriminatorChildMap', () => {
  it.each([
    {
      title: 'a union schema has no discriminatorPropertyName',
      schema: ast.factory.createSchema({
        type: 'union',
        members: [
          ast.factory.createSchema({ type: 'intersection', members: [refSchema('Cat'), objectSchema([{ name: 'kind', schema: enumSchema(['cat']) }])] }),
        ],
      }),
    },
    {
      title: 'a member is not an intersection',
      schema: ast.factory.createSchema({ type: 'union', members: [refSchema('Cat')], discriminatorPropertyName: 'kind' }),
    },
    {
      title: 'a member misses the discriminant property',
      schema: ast.factory.createSchema({
        type: 'union',
        members: [
          ast.factory.createSchema({ type: 'intersection', members: [refSchema('Cat'), objectSchema([{ name: 'other', schema: enumSchema(['x']) }])] }),
        ],
        discriminatorPropertyName: 'kind',
      }),
    },
  ])('returns an empty map when $title', ({ schema }) => {
    expect(buildDiscriminatorChildMap([schema]).size).toBe(0)
  })

  it('unwraps an intersection wrapping a discriminated union (Case 2)', () => {
    const innerMember = ast.factory.createSchema({
      type: 'intersection',
      members: [refSchema('Dog'), objectSchema([{ name: 'kind', schema: enumSchema(['dog']) }])],
    })
    const innerUnion = ast.factory.createSchema({
      type: 'union',
      members: [innerMember],
      discriminatorPropertyName: 'kind',
    })
    const outerIntersection = ast.factory.createSchema({ type: 'intersection', members: [innerUnion] })

    const map = buildDiscriminatorChildMap([outerIntersection])
    expect(map.get('Dog')).toStrictEqual([{ propertyName: 'kind', enumValues: ['dog'] }])
  })

  it('merges enum values when the same child appears in multiple parents', () => {
    const memberA = ast.factory.createSchema({
      type: 'intersection',
      members: [refSchema('Pet'), objectSchema([{ name: 'kind', schema: enumSchema(['cat']) }])],
    })
    const memberB = ast.factory.createSchema({
      type: 'intersection',
      members: [refSchema('Pet'), objectSchema([{ name: 'kind', schema: enumSchema(['kitten']) }])],
    })
    const unionA = ast.factory.createSchema({ type: 'union', members: [memberA], discriminatorPropertyName: 'kind' })
    const unionB = ast.factory.createSchema({ type: 'union', members: [memberB], discriminatorPropertyName: 'kind' })

    const map = buildDiscriminatorChildMap([unionA, unionB])
    expect(map.get('Pet')).toStrictEqual([{ propertyName: 'kind', enumValues: ['cat', 'kitten'] }])
  })
})

describe('patchDiscriminatorNode', () => {
  it('intersects a ref alias with the discriminant and keeps the annotations on the alias', () => {
    const alias = ast.factory.createSchema({
      type: 'ref',
      name: 'Wrapper',
      ref: '#/components/schemas/Target',
      description: 'A wrapper',
    })

    const patched = patchDiscriminatorNode(alias, { propertyName: 'kind', enumValues: ['two'] })

    expect(patched).toMatchObject({
      type: 'intersection',
      name: 'Wrapper',
      description: 'A wrapper',
      members: [
        { type: 'ref', name: 'Target', ref: '#/components/schemas/Target' },
        { type: 'object', properties: [{ name: 'kind', required: true, schema: { type: 'enum', enumValues: ['two'] } }] },
      ],
    })
    expect(ast.schema.narrow(patched, 'intersection')?.members?.[0]).not.toHaveProperty('description')
  })
})
