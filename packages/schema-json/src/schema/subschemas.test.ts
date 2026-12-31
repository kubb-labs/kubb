import { describe, expect, it } from 'vitest'
import { isSchema, readMembers, toSubschema } from './subschemas.ts'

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
