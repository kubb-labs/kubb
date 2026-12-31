import { describe, expect, it } from 'vitest'
import { createSchema } from '../nodes/schema.ts'
import { getName, getTarget, isBareRef, mergeSchema, refName } from './refs.ts'

describe('refName', () => {
  it.each([
    { ref: '#/components/schemas/https%3A~1~1geojson.org~1schema~1Point.json', expected: 'https://geojson.org/schema/Point.json' },
    { ref: '#/components/schemas/100%', expected: '100%' },
  ])('decodes the last segment of $ref', ({ ref, expected }) => {
    expect(refName(ref)).toBe(expected)
  })
})

describe('isBareRef', () => {
  it('returns true for a ref without modifiers', () => {
    expect(isBareRef(createSchema({ type: 'ref', ref: '#/components/schemas/Pet' }))).toBe(true)
  })

  it('returns false for ref modifiers and metadata', () => {
    expect(isBareRef(createSchema({ type: 'ref', ref: '#/components/schemas/Pet', nullable: true }))).toBe(false)
    expect(isBareRef(createSchema({ type: 'ref', ref: '#/components/schemas/Pet', default: 'pet' }))).toBe(false)
    expect(isBareRef(createSchema({ type: 'ref', ref: '#/components/schemas/Pet', description: 'Pet' }))).toBe(false)
    expect(isBareRef(createSchema({ type: 'ref', ref: '#/components/schemas/Pet', examples: ['pet'] }))).toBe(false)
  })

  it('checks modifiers inherited from the resolved schema', () => {
    const schema = createSchema({ type: 'object', optional: true })
    const ref = createSchema({ type: 'ref', ref: '#/components/schemas/Pet', schema })

    expect(isBareRef(ref)).toBe(false)
  })

  it('returns false when omit keys are present', () => {
    const ref = createSchema({ type: 'ref', ref: '#/components/schemas/Pet' })

    expect(isBareRef(ref, ['id'])).toBe(false)
  })
})

describe('mergeSchema', () => {
  it('merges sibling overrides over the resolved schema', () => {
    const resolved = createSchema({ type: 'object', description: 'Original' })
    const ref = createSchema({
      type: 'ref',
      name: 'Pet',
      ref: '#/components/schemas/Pet',
      schema: resolved,
      description: 'Override',
      readOnly: true,
    })

    const merged = mergeSchema(ref)
    expect(merged.description).toBe('Override')
    expect(merged.readOnly).toBe(true)
    expect(merged.type).toBe('object')
  })

  it('keeps resolved fields when the ref override is undefined', () => {
    const resolved = createSchema({ type: 'string', description: 'Original', readOnly: true })
    const ref = createSchema({ type: 'ref', name: 'Pet', ref: '#/components/schemas/Pet', schema: resolved, description: undefined })

    const merged = mergeSchema(ref)
    expect(merged.description).toBe('Original')
    expect(merged.readOnly).toBe(true)
  })
})

describe('getName', () => {
  it('prefers the targetName of a ref node', () => {
    const node = createSchema({ type: 'ref', ref: '#/components/schemas/Order', targetName: 'OrderSchema' })
    expect(getName(node)).toBe('OrderSchema')
    expect(getName(createSchema({ type: 'string' }))).toBeUndefined()
  })
})

describe('getTarget', () => {
  it('follows a ref by one step', () => {
    const pet = createSchema({ type: 'object', name: 'Pet' })
    const alias = createSchema({ type: 'ref', ref: '#/components/schemas/Pet', schema: pet })
    const node = createSchema({ type: 'ref', ref: '#/components/schemas/Alias', schema: alias })

    expect(getTarget(node)).toBe(alias)
    expect(getTarget(alias)).toBe(pet)
  })

  it('gives undefined for a circular ref and for other nodes', () => {
    expect(getTarget(createSchema({ type: 'ref', ref: '#/components/schemas/Pet' }))).toBeUndefined()
    expect(getTarget(createSchema({ type: 'string' }))).toBeUndefined()
    expect(getTarget(undefined)).toBeUndefined()
  })
})
