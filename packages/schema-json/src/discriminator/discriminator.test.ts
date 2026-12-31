import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { createRefs } from '../context/refs.ts'
import { createSchemaParser } from '../parser/schema-parser.ts'
import { extractDiscriminatedAllOfMembers } from './all-of-members.ts'
import { getMappingKeys, includeOwnName } from './mapping.ts'
import { typedKeys } from './property.ts'
import { narrowUnionMembers } from './union-members.ts'
import type { SchemaObject } from '../schema/schema-object.ts'

function setup(schemas: Record<string, unknown>) {
  const document = { components: { schemas } }
  const refs = createRefs({ document, schemaPrefix: '#/components/schemas/' })
  return { refs, parse: createSchemaParser({ refs, definitions: schemas }).parse }
}

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

/** The enum values a narrowed member pins its discriminator property to, or `undefined` when it was not narrowed. */
function narrowedValues(node: ast.SchemaNode, propertyName: string): Array<unknown> | undefined {
  const intersection = ast.schema.narrow(node, 'intersection')
  if (!intersection) return undefined
  const literal = ast.schema.narrow(intersection.members!.at(-1), 'object')
  const property = literal?.properties?.find((prop) => prop.name === propertyName)
  return ast.schema.narrow(property?.schema, 'enum')?.enumValues
}

describe('typedKeys', () => {
  it.each([
    { keys: ['1', '2.5'], propertyType: 'integer', expected: [1, 2.5] },
    { keys: ['', ' ', 'abc', 'Infinity'], propertyType: 'number', expected: ['', ' ', 'abc', 'Infinity'] },
    { keys: ['TRUE', 'false', 'yes'], propertyType: 'boolean', expected: [true, false, 'yes'] },
  ])('types $keys as $propertyType', ({ keys, propertyType, expected }) => {
    expect(typedKeys({ keys, propertyType })).toStrictEqual(expected)
  })
})

describe('getMappingKeys', () => {
  it('adds the keys of a nested discriminator on the same property, and survives a cycle', () => {
    const { refs } = setup({
      Dog: {
        oneOf: [ref('Puppy')],
        discriminator: { propertyName: 'kind', mapping: { puppy: '#/components/schemas/Puppy', self: '#/components/schemas/Dog' } },
      },
      Puppy: { type: 'object' },
    })

    expect(getMappingKeys({ discriminator: { propertyName: 'kind', mapping: { dog: '#/components/schemas/Dog' } }, refs })).toStrictEqual([
      'dog',
      'puppy',
      'self',
    ])
  })
})

describe('narrowUnionMembers', () => {
  it('narrows mapped members with typed values and leaves the default member and non-object members alone', () => {
    const { refs, parse } = setup({
      One: { type: 'object', properties: { code: { type: 'integer' } } },
      Other: { type: 'object', properties: { code: { type: 'integer' } } },
      List: { type: 'array', items: { type: 'string' } },
    })
    const discriminator = {
      propertyName: 'code',
      mapping: { '1': '#/components/schemas/One', '2': '#/components/schemas/List' },
      defaultMapping: 'Other',
    }

    const [one, other, list] = narrowUnionMembers({
      unionMembers: [ref('One'), ref('Other'), ref('List')],
      discriminator,
      discriminatorMode: 'preserve',
      sharedPropertiesNode: undefined,
      parse,
      name: 'Shape',
      refs,
    })

    expect(narrowedValues(one!, 'code')).toStrictEqual([1])
    expect(other).toMatchObject({ type: 'ref', name: 'Other' })
    expect(list).toMatchObject({ type: 'ref', name: 'List' })
  })

  it('uses the schema name without a mapping, unless the member already pins the property', () => {
    const { refs, parse } = setup({
      Cat: { type: 'object', properties: { petType: { type: 'string' } } },
      Dog: { type: 'object', properties: { petType: { const: 'dog' } } },
    })

    const [cat, dog] = narrowUnionMembers({
      unionMembers: [ref('Cat'), ref('Dog')],
      discriminator: { propertyName: 'petType' },
      discriminatorMode: 'preserve',
      sharedPropertiesNode: undefined,
      parse,
      name: 'Pet',
      refs,
    })

    expect(narrowedValues(cat!, 'petType')).toStrictEqual(['Cat'])
    expect(narrowedValues(dog!, 'petType')).toBeUndefined()
  })

  function narrowCat({
    petType,
    mapping = { cat: '#/components/schemas/Cat' },
    discriminatorMode = 'preserve',
    required = true,
  }: {
    petType: unknown
    mapping?: Record<string, string>
    discriminatorMode?: 'preserve' | 'propagate'
    required?: boolean
  }) {
    const { refs, parse } = setup({
      Cat: { type: 'object', required: required ? ['petType'] : [], properties: { petType } },
      CatType: { type: 'string', enum: ['cat'] },
      PetType: { type: 'string', enum: ['cat', 'dog'] },
      BirdType: { type: 'string', enum: ['bird'] },
    })
    const [cat] = narrowUnionMembers({
      unionMembers: [ref('Cat')],
      discriminator: { propertyName: 'petType', mapping },
      discriminatorMode,
      sharedPropertiesNode: undefined,
      parse,
      name: 'Pet',
      refs,
    })

    return cat!
  }

  it.each([
    { pin: 'a nullable enum $ref', petType: { anyOf: [ref('CatType'), { type: 'null' }] } },
    { pin: 'an allOf-wrapped enum $ref', petType: { allOf: [ref('CatType')], description: 'The kind of pet.' } },
  ])('keeps a member that pins its mapped value through $pin unchanged in preserve mode', ({ petType }) => {
    expect(narrowCat({ petType })).toMatchObject({ type: 'ref', name: 'Cat' })
  })

  it('keeps the discriminator of a pinned member required when the member declares it optional', () => {
    const cat = ast.schema.narrow(narrowCat({ petType: ref('CatType'), required: false }), 'intersection')
    const required = ast.schema.narrow(cat?.members?.[1], 'object')?.properties[0]

    expect(cat?.members?.[0]).toMatchObject({ type: 'ref', name: 'Cat' })
    expect(required).toMatchObject({ name: 'petType', required: true, schema: { type: 'ref', ref: '#/components/schemas/CatType' } })
  })

  it('narrows a member whose oneOf has an alternative that pins nothing', () => {
    const { refs, parse } = setup({
      Cat: { type: 'object', required: ['petType'], properties: { petType: { const: 'cat' } } },
      Mixed: { oneOf: [{ type: 'object' }, ref('Cat')] },
    })
    const [mixed] = narrowUnionMembers({
      unionMembers: [ref('Mixed')],
      discriminator: { propertyName: 'petType', mapping: { cat: '#/components/schemas/Mixed' } },
      discriminatorMode: 'preserve',
      sharedPropertiesNode: undefined,
      parse,
      name: 'Pet',
      refs,
    })

    expect(narrowedValues(mixed!, 'petType')).toStrictEqual(['cat'])
  })

  it('keeps a member unchanged when two of its alternatives lead to the same nested oneOf', () => {
    const { refs, parse } = setup({
      Cat: { type: 'object', required: ['petType'], properties: { petType: { const: 'cat' } } },
      Dog: { type: 'object', required: ['petType'], properties: { petType: { const: 'dog' } } },
      Pets: { oneOf: [ref('Cat'), ref('Dog')] },
      DogOrPets: { oneOf: [ref('Dog'), ref('Pets')] },
      Nested: { oneOf: [ref('Pets'), ref('DogOrPets')] },
    })
    const [nested] = narrowUnionMembers({
      unionMembers: [ref('Nested')],
      discriminator: { propertyName: 'petType', mapping: { cat: '#/components/schemas/Nested', dog: '#/components/schemas/Nested' } },
      discriminatorMode: 'preserve',
      sharedPropertiesNode: undefined,
      parse,
      name: 'Pet',
      refs,
    })

    expect(nested).toMatchObject({ type: 'ref', name: 'Nested' })
  })

  it('keeps a member that pins one of the two keys mapped to it unchanged in preserve mode', () => {
    const mapping = { cat: '#/components/schemas/Cat', kitty: '#/components/schemas/Cat' }

    expect(narrowCat({ petType: ref('CatType'), mapping })).toMatchObject({ type: 'ref', name: 'Cat' })
  })

  it('narrows a member whose enum also allows a value outside its mapping in preserve mode', () => {
    const petType = { type: 'string', enum: ['cat', 'kitten'] }

    expect(narrowedValues(narrowCat({ petType }), 'petType')).toStrictEqual(['cat'])
  })

  /** The `memberOf` link of a narrowed member's discriminant, or `undefined` when it has none. */
  function memberOf(node: ast.SchemaNode) {
    const literal = ast.schema.narrow(ast.schema.narrow(node, 'intersection')?.members?.at(-1), 'object')
    return ast.schema.narrow(literal?.properties.find((prop) => prop.name === 'petType')?.schema, 'enum')?.memberOf?.ref
  }

  it.each([
    { name: 'a nullable shared enum $ref', petType: { anyOf: [ref('PetType'), { type: 'null' }] } },
    { name: 'an allOf-wrapped shared enum $ref', petType: { allOf: [ref('PetType')], description: 'The kind of pet.' } },
  ])('links the discriminant of a member typed with $name to that enum in preserve mode', ({ petType }) => {
    expect(memberOf(narrowCat({ petType }))).toBe('#/components/schemas/PetType')
  })

  it.each([
    { name: 'an enum $ref without the mapped value', petType: ref('BirdType'), discriminatorMode: 'preserve' as const },
    { name: 'a shared enum $ref in propagate mode', petType: ref('PetType'), discriminatorMode: 'propagate' as const },
  ])('leaves the discriminant unlinked for $name', ({ petType, discriminatorMode }) => {
    expect(memberOf(narrowCat({ petType, discriminatorMode }))).toBeUndefined()
  })

  it('narrows a member that pins its mapped value in propagate mode', () => {
    expect(narrowedValues(narrowCat({ petType: ref('CatType'), discriminatorMode: 'propagate' }), 'petType')).toStrictEqual(['cat'])
  })
})

describe('extractDiscriminatedAllOfMembers', () => {
  it('replaces a discriminated oneOf parent with the child discriminant value', () => {
    const { refs } = setup({
      Pet: {
        oneOf: [ref('Cat')],
        discriminator: { propertyName: 'kind', mapping: { cat: '#/components/schemas/Cat' } },
        properties: { kind: { type: 'string' } },
      },
      Cat: { allOf: [ref('Pet'), { type: 'object' }] },
    })
    const inline = { type: 'object' } as SchemaObject

    expect(extractDiscriminatedAllOfMembers({ allOfMembers: [ref('Pet'), inline], name: 'Cat', refs })).toStrictEqual({
      members: [inline],
      discriminantValues: [{ propertyName: 'kind', values: ['cat'] }],
    })
  })

  describe('with narrowBase', () => {
    const shapes = {
      Base: {
        type: 'object',
        properties: { kind: { type: 'string' } },
        discriminator: {
          propertyName: 'kind',
          mapping: { circle: '#/components/schemas/Circle', round: '#/components/schemas/Circle', box: '#/components/schemas/Box' },
        },
      },
      Circle: { allOf: [ref('Base'), { type: 'object' }] },
    }
    const inline = { type: 'object' } as SchemaObject

    it('keeps the base member and collects every key mapped to the child', () => {
      const { refs } = setup(shapes)

      expect(extractDiscriminatedAllOfMembers({ allOfMembers: [ref('Base'), inline], name: 'Circle', refs, narrowBase: true })).toStrictEqual({
        members: [ref('Base'), inline],
        discriminantValues: [{ propertyName: 'kind', values: ['circle', 'round'] }],
      })
    })

    it('collects no values for a child the mapping does not name', () => {
      const { refs } = setup(shapes)

      expect(
        extractDiscriminatedAllOfMembers({ allOfMembers: [ref('Base'), inline], name: 'Square', refs, narrowBase: true }).discriminantValues,
      ).toStrictEqual([])
    })

    it('reads the property type from the child when the parent declares none', () => {
      const { refs } = setup({
        Base: { type: 'object', required: ['kind'], discriminator: { propertyName: 'kind', mapping: { '1': '#/components/schemas/Child' } } },
        Child: { allOf: [ref('Base'), { type: 'object', properties: { kind: { type: 'integer' } } }] },
      })

      expect(extractDiscriminatedAllOfMembers({ allOfMembers: [ref('Base'), inline], name: 'Child', refs, narrowBase: true }).discriminantValues).toStrictEqual(
        [{ propertyName: 'kind', values: [1] }],
      )
    })

    it('stops at a child that maps back to its own parent', () => {
      const { refs } = setup({
        Base: {
          type: 'object',
          properties: { kind: { type: 'string' } },
          discriminator: { propertyName: 'kind', mapping: { loop: '#/components/schemas/Loop' } },
        },
        Loop: {
          allOf: [ref('Base'), { type: 'object', discriminator: { propertyName: 'kind', mapping: { again: '#/components/schemas/Base' } } }],
        },
      })

      expect(extractDiscriminatedAllOfMembers({ allOfMembers: [ref('Base'), inline], name: 'Loop', refs, narrowBase: true }).discriminantValues).toStrictEqual([
        { propertyName: 'kind', values: ['loop', 'again'] },
      ])
    })
  })
})

describe('includeOwnName', () => {
  const base = { type: 'object', properties: { kind: { type: 'string' } } } as SchemaObject
  const definitions = { Base: base }

  it('adds the component name to the keys', () => {
    expect(includeOwnName({ keys: ['circle'], propertyType: 'string', schema: base, name: 'Base', definitions })).toStrictEqual(['circle', 'Base'])
  })

  it('keeps the keys when the property declares an enum or const', () => {
    const discriminator = { propertyName: 'kind' }
    const withEnum = { ...base, discriminator, properties: { kind: { type: 'string', enum: ['circle'] } } } as SchemaObject
    const withConst = { ...base, discriminator, properties: { kind: { const: 'circle' } } } as SchemaObject
    const pinned = { Base: withEnum, Other: withConst }

    expect(includeOwnName({ keys: ['circle'], propertyType: 'string', schema: withEnum, name: 'Base', definitions: pinned })).toStrictEqual(['circle'])
    expect(includeOwnName({ keys: ['circle'], propertyType: undefined, schema: withConst, name: 'Other', definitions: pinned })).toStrictEqual(['circle'])
  })

  it('keeps the keys for an inline schema that shares a component name', () => {
    expect(includeOwnName({ keys: ['circle'], propertyType: 'string', schema: { ...base }, name: 'Base', definitions })).toStrictEqual(['circle'])
  })

  it('keeps the keys when the mapping already holds the name', () => {
    expect(includeOwnName({ keys: ['Base', 'circle'], propertyType: 'string', schema: base, name: 'Base', definitions })).toStrictEqual(['Base', 'circle'])
  })
})
