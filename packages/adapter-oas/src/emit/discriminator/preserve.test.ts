import { ast, createSchemas, type SchemaNames } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import {
  type Discriminator,
  type DiscriminatorConfig,
  extractDiscriminatedAllOfMembers,
  findDiscriminators,
  getMappingKeys,
  includeOwnName,
  narrowUnionMembers,
  typedKeys,
} from './preserve.ts'
import { createRefs } from '../../refs.ts'
import { createSchemaParser } from '../../schemaParser.ts'
import type { SchemaObject } from '../../types.ts'

const options = { keyword: 'discriminator', read: (value: unknown) => value as Discriminator }
const config: DiscriminatorConfig = { ...options, mode: 'preserve', narrowBase: true }
const names: SchemaNames = { get: () => undefined, has: () => true, getRef: (name) => `#/components/schemas/${name}` }

function setup(schemas: Record<string, unknown>) {
  const document = { openapi: '3.1.0', info: { title: 'Pets', version: '1' }, paths: {}, components: { schemas } }
  const refs = createRefs(document)
  const added = createSchemas({ document, rules: [createSchemaParser({ refs, discriminator: options }).rule] })
  for (const [name, schema] of Object.entries(schemas)) added.add({ name, schema, pointer: `#/components/schemas/${name}` })

  return { refs, parse: added.parse }
}

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

/** The enum values a narrowed member pins its discriminator property to, or `null` when it was not narrowed. */
function narrowedValues(node: ast.SchemaNode, propertyName: string): Array<unknown> | null {
  const intersection = ast.schema.narrow(node, 'intersection')
  if (!intersection) return null
  const literal = ast.schema.narrow(intersection.members!.at(-1), 'object')
  const property = literal?.properties?.find((prop) => prop.name === propertyName)
  return ast.schema.narrow(property?.schema, 'enum')?.enumValues ?? null
}

describe('typedKeys', () => {
  it.each([
    { keys: ['1', '2.5'], propertyType: 'integer', expected: [1, 2.5] },
    { keys: ['', ' ', 'abc', 'Infinity'], propertyType: 'number', expected: ['', ' ', 'abc', 'Infinity'] },
    { keys: ['TRUE', 'false', 'yes'], propertyType: 'boolean', expected: [true, false, 'yes'] },
    { keys: ['1', 'true'], propertyType: 'string', expected: ['1', 'true'] },
  ])('types $keys as $propertyType', ({ keys, propertyType, expected }) => {
    expect(typedKeys({ keys, propertyType })).toStrictEqual(expected)
  })
})

describe('findDiscriminators', () => {
  it('returns every key that maps to the ref', () => {
    const mapping = { dog: '#/components/schemas/Dog', cat: '#/components/schemas/Cat', hound: '#/components/schemas/Dog' }

    expect(findDiscriminators({ mapping, ref: '#/components/schemas/Dog' })).toStrictEqual(['dog', 'hound'])
    expect(findDiscriminators({ mapping, ref: undefined })).toStrictEqual([])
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

    expect(getMappingKeys({ discriminator: { propertyName: 'kind', mapping: { dog: '#/components/schemas/Dog' } }, refs, config })).toStrictEqual([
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
      defaultRef: '#/components/schemas/Other',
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
    expect(narrowedValues(dog!, 'petType')).toBeNull()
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
    { pin: 'an enum $ref', petType: ref('CatType') },
    { pin: 'a const', petType: { const: 'cat' } },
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
    { name: 'a shared enum $ref', petType: ref('PetType') },
    { name: 'a nullable shared enum $ref', petType: { anyOf: [ref('PetType'), { type: 'null' }] } },
    { name: 'an allOf-wrapped shared enum $ref', petType: { allOf: [ref('PetType')], description: 'The kind of pet.' } },
  ])('links the discriminant of a member typed with $name to that enum in preserve mode', ({ petType }) => {
    expect(memberOf(narrowCat({ petType }))).toBe('#/components/schemas/PetType')
  })

  it.each([
    { name: 'an inline enum', petType: { type: 'string', enum: ['cat', 'kitten'] }, discriminatorMode: 'preserve' as const },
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

    expect(extractDiscriminatedAllOfMembers({ allOfMembers: [ref('Pet'), inline], name: 'Cat', refs, names, config })).toStrictEqual({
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

      expect(extractDiscriminatedAllOfMembers({ allOfMembers: [ref('Base'), inline], name: 'Circle', refs, names, config, narrowBase: true })).toStrictEqual({
        members: [ref('Base'), inline],
        discriminantValues: [{ propertyName: 'kind', values: ['circle', 'round'] }],
      })
    })

    it('collects no values without narrowBase', () => {
      const { refs } = setup(shapes)

      expect(extractDiscriminatedAllOfMembers({ allOfMembers: [ref('Base'), inline], name: 'Circle', refs, names, config }).discriminantValues).toStrictEqual(
        [],
      )
    })

    it('collects no values for a child the mapping does not name', () => {
      const { refs } = setup(shapes)

      expect(
        extractDiscriminatedAllOfMembers({ allOfMembers: [ref('Base'), inline], name: 'Square', refs, names, config, narrowBase: true }).discriminantValues,
      ).toStrictEqual([])
    })

    it('reads the property type from the child when the parent declares none', () => {
      const { refs } = setup({
        Base: { type: 'object', required: ['kind'], discriminator: { propertyName: 'kind', mapping: { '1': '#/components/schemas/Child' } } },
        Child: { allOf: [ref('Base'), { type: 'object', properties: { kind: { type: 'integer' } } }] },
      })

      expect(
        extractDiscriminatedAllOfMembers({ allOfMembers: [ref('Base'), inline], name: 'Child', refs, names, config, narrowBase: true }).discriminantValues,
      ).toStrictEqual([{ propertyName: 'kind', values: [1] }])
    })

    it('leaves a missing reference to the caller instead of throwing', () => {
      const { refs } = setup({})

      expect(() => extractDiscriminatedAllOfMembers({ allOfMembers: [ref('Missing')], name: 'Child', refs, names, config, narrowBase: true })).not.toThrow()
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

      expect(
        extractDiscriminatedAllOfMembers({ allOfMembers: [ref('Base'), inline], name: 'Loop', refs, names, config, narrowBase: true }).discriminantValues,
      ).toStrictEqual([{ propertyName: 'kind', values: ['loop', 'again'] }])
    })
  })
})

describe('includeOwnName', () => {
  const base = { type: 'object', properties: { kind: { type: 'string' } } } as SchemaObject
  const document = { openapi: '3.1.0', info: { title: 'Pets', version: '1' }, paths: {}, components: { schemas: { Base: base } } }
  const refs = createRefs(document)

  it('adds the component name to the keys', () => {
    expect(includeOwnName({ propertyName: 'kind', keys: ['circle'], propertyType: 'string', schema: base, name: 'Base', names, refs })).toStrictEqual([
      'circle',
      'Base',
    ])
  })

  it('adds the name when the property type is not declared', () => {
    expect(includeOwnName({ propertyName: 'kind', keys: ['circle'], propertyType: undefined, schema: base, name: 'Base', names, refs })).toStrictEqual([
      'circle',
      'Base',
    ])
  })

  it('keeps the keys when the property declares an enum or const', () => {
    const withEnum = { ...base, properties: { kind: { type: 'string', enum: ['circle'] } } } as SchemaObject
    const withConst = { ...base, properties: { kind: { const: 'circle' } } } as SchemaObject
    const doc = { ...document, components: { schemas: { Base: withEnum, Other: withConst } } }

    expect(
      includeOwnName({ propertyName: 'kind', keys: ['circle'], propertyType: 'string', schema: withEnum, name: 'Base', names, refs: createRefs(doc) }),
    ).toStrictEqual(['circle'])
    expect(
      includeOwnName({ propertyName: 'kind', keys: ['circle'], propertyType: undefined, schema: withConst, name: 'Other', names, refs: createRefs(doc) }),
    ).toStrictEqual(['circle'])
  })

  it('keeps the keys when the property type is not a string', () => {
    expect(includeOwnName({ propertyName: 'kind', keys: ['1'], propertyType: 'integer', schema: base, name: 'Base', names, refs })).toStrictEqual(['1'])
  })

  it('keeps the keys for an unnamed schema', () => {
    expect(includeOwnName({ propertyName: 'kind', keys: ['circle'], propertyType: 'string', schema: base, name: null, names, refs })).toStrictEqual(['circle'])
  })

  it('keeps the keys for an inline schema that shares a component name', () => {
    expect(includeOwnName({ propertyName: 'kind', keys: ['circle'], propertyType: 'string', schema: { ...base }, name: 'Base', names, refs })).toStrictEqual([
      'circle',
    ])
  })

  it('keeps the keys when the mapping already holds the name', () => {
    expect(includeOwnName({ propertyName: 'kind', keys: ['Base', 'circle'], propertyType: 'string', schema: base, name: 'Base', names, refs })).toStrictEqual([
      'Base',
      'circle',
    ])
  })
})
