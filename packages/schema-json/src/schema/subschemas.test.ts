import { describe, expect, it } from 'vitest'
import { flattenSchema, isSchema, readMembers, toSubschema } from './subschemas.ts'

describe('isSchema', () => {
  it('accepts an object and refuses a boolean, an array and null', () => {
    expect(isSchema({ type: 'string' })).toBe(true)
    expect(isSchema({ $ref: '#/components/schemas/Pet' })).toBe(true)
    expect(isSchema(true)).toBe(false)
    expect(isSchema([])).toBe(false)
    expect(isSchema(null)).toBe(false)
  })
})

describe('toSubschema', () => {
  it('keeps a schema and a boolean, and gives the empty schema for anything else', () => {
    const schema = { type: 'string' }

    expect(toSubschema(schema)).toBe(schema)
    expect(toSubschema(false)).toBe(false)
    expect(toSubschema('nope')).toEqual({})
    expect(toSubschema(null)).toEqual({})
  })
})

describe('readMembers', () => {
  it('lists the object members of a composition keyword', () => {
    const pet = { $ref: '#/components/schemas/Pet' }
    const text = { type: 'string' } as const

    expect(readMembers({ allOf: [text, pet] }, 'allOf')).toEqual([text, pet])
  })

  it('gives an empty list for a missing keyword', () => {
    expect(readMembers({ type: 'string' }, 'oneOf')).toEqual([])
  })
})

describe('flattenSchema', () => {
  it('merges plain allOf fragments into the parent schema without overwriting existing keys', () => {
    const schema = {
      type: 'object' as const,
      description: 'existing',
      allOf: [{ description: 'from allOf' }, { example: 'Fido' }],
    }
    const result = flattenSchema(schema)

    expect(result).not.toHaveProperty('allOf')
    expect(result).toMatchObject({
      type: 'object',
      description: 'existing',
      example: 'Fido',
    })
  })

  it('keeps a null value of the parent schema over the value of a fragment', () => {
    expect(flattenSchema({ default: null, allOf: [{ type: 'string', default: 'Fido' }] })).toStrictEqual({ type: 'string', default: null })
  })
})
