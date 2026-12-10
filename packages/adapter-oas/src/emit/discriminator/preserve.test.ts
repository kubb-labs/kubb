import { ast } from '@kubb/kit'
import { describe, expect, it } from 'vitest'
import { createSchemaParser } from '../../schemaParser.ts'
import { createRefs } from '../../refs.ts'
import type { Document, SchemaObject } from '../../types.ts'
import { extractDiscriminatedAllOfMembers, findDiscriminators, getDefaultMappingRef, getMappingKeys, narrowUnionMembers, typedKeys } from './preserve.ts'

function setup(schemas: Record<string, unknown>) {
  const document = { openapi: '3.1.0', info: { title: 'Pets', version: '1' }, paths: {}, components: { schemas } } as Document
  const refs = createRefs(document)
  return { refs, parse: createSchemaParser({ document, refs }).parse }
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

describe('getDefaultMappingRef', () => {
  it.each([
    { defaultMapping: 'Other', expected: '#/components/schemas/Other' },
    { defaultMapping: '#/components/schemas/Other', expected: '#/components/schemas/Other' },
    { defaultMapping: undefined, expected: undefined },
  ])('reads $defaultMapping as $expected', ({ defaultMapping, expected }) => {
    expect(getDefaultMappingRef({ propertyName: 'kind', defaultMapping })).toBe(expected)
  })
})

describe('findDiscriminators', () => {
  it('returns every key that maps to the ref', () => {
    const mapping = { dog: '#/components/schemas/Dog', cat: '#/components/schemas/Cat', hound: '#/components/schemas/Dog' }

    expect(findDiscriminators({ mapping, ref: '#/components/schemas/Dog' })).toStrictEqual(['dog', 'hound'])
    expect(findDiscriminators({ mapping, ref: undefined })).toStrictEqual([])
  })

  it('reads a bare schema name in the mapping as a component ref', () => {
    const mapping = { dog: 'Dog', cat: '#/components/schemas/Cat' }

    expect(findDiscriminators({ mapping, ref: '#/components/schemas/Dog' })).toStrictEqual(['dog'])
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

  it('follows bare schema names in the mapping', () => {
    const { refs } = setup({
      Dog: { oneOf: [ref('Puppy')], discriminator: { propertyName: 'kind', mapping: { puppy: 'Puppy' } } },
      Puppy: { type: 'object' },
    })

    expect(getMappingKeys({ discriminator: { propertyName: 'kind', mapping: { dog: 'Dog' } }, refs })).toStrictEqual(['dog', 'puppy'])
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
      sharedPropertiesNode: undefined,
      parse,
      name: 'Pet',
      refs,
    })

    expect(narrowedValues(cat!, 'petType')).toStrictEqual(['Cat'])
    expect(narrowedValues(dog!, 'petType')).toBeNull()
  })

  it.each([
    { discriminatorMode: 'preserve', outcome: 'skips', expected: [null, ['dog']] },
    { discriminatorMode: 'propagate', outcome: 'narrows', expected: [['cat'], ['dog']] },
  ] as const)('$outcome a mapped member that already pins its mapped value in $discriminatorMode mode', ({ discriminatorMode, expected }) => {
    const { refs, parse } = setup({
      Cat: { type: 'object', properties: { petType: ref('CatType') } },
      CatType: { type: 'string', enum: ['cat'] },
      Dog: { type: 'object', properties: { petType: { type: 'string', enum: ['dog', 'puppy'] } } },
    })

    const members = narrowUnionMembers({
      unionMembers: [ref('Cat'), ref('Dog')],
      discriminator: { propertyName: 'petType', mapping: { cat: '#/components/schemas/Cat', dog: '#/components/schemas/Dog' } },
      discriminatorMode,
      sharedPropertiesNode: undefined,
      parse,
      name: 'Pet',
      refs,
    })

    expect(members.map((member) => narrowedValues(member, 'petType'))).toStrictEqual(expected)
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
})
