import { describe, expect, it } from 'vitest'
import { refTarget } from '../nodes/node-kinds.ts'
import { createProperty } from '../nodes/property.ts'
import { createSchema } from '../nodes/schema.ts'
import { getLiterals, inferDiscriminator, findProperties } from './schema-properties.ts'

describe('findProperties', () => {
  it('does not find properties in union branches', () => {
    const node = createSchema({
      type: 'union',
      members: [
        createSchema({
          type: 'object',
          properties: [createProperty({ name: 'type', schema: createSchema({ type: 'enum', enumValues: ['cat'] }) })],
        }),
      ],
    })

    expect(findProperties({ node, propertyName: 'type' })).toStrictEqual([])
  })

  it('terminates for circular resolved references', () => {
    const node = createSchema({ type: 'ref', name: 'Node' })
    node[refTarget] = node

    expect(findProperties({ node, propertyName: 'type' })).toStrictEqual([])
  })
})

describe('getLiterals', () => {
  it('collects unique values from enums, references, and unions', () => {
    const cat = createSchema({ type: 'enum', enumValues: ['cat'] })
    const node = createSchema({
      type: 'union',
      members: [createSchema({ type: 'ref', name: 'Cat', schema: cat }), cat, createSchema({ type: 'enum', enumValues: ['dog', null] })],
    })

    expect(getLiterals(node)).toStrictEqual(['cat', 'dog', null])
  })

  it('prefers named enum values', () => {
    const node = createSchema({
      type: 'enum',
      enumValues: ['ignored'],
      namedEnumValues: [{ name: 'Cat', value: 'cat', primitive: 'string' }],
    })

    expect(getLiterals(node)).toStrictEqual(['cat'])
  })
})

describe('inferDiscriminator', () => {
  it('treats a property found through both a ref and a local declaration as one literal', () => {
    // An allOf member exposes `type` twice for the same value: once through its own ref, once
    // through a sibling object in the same intersection. Without deduplication that reads as two
    // conflicting literals and the branch is wrongly rejected.
    const property = createProperty({ name: 'type', required: true, schema: createSchema({ type: 'enum', enumValues: ['dog'] }) })
    const object = createSchema({ type: 'object', properties: [property] })
    const ref = createSchema({ type: 'ref', name: 'Dog', schema: object })
    const dogMember = createSchema({ type: 'intersection', members: [ref, createSchema({ type: 'object', properties: [property] })] })

    const catMember = createSchema({
      type: 'object',
      properties: [createProperty({ name: 'type', required: true, schema: createSchema({ type: 'enum', enumValues: ['cat'] }) })],
    })

    expect(inferDiscriminator([dogMember, catMember])).toBe('type')
  })
})
