import { describe, expect, it } from 'vitest'
import { isObject, isRecord } from './is-record.ts'

describe('isRecord', () => {
  it('accepts an object and refuses an array, null and a primitive', () => {
    expect(isRecord({ a: 1 })).toBe(true)
    expect(isRecord([])).toBe(false)
    expect(isRecord(null)).toBe(false)
    expect(isRecord('a')).toBe(false)
  })
})

describe('isObject', () => {
  it('accepts an object and an array, and refuses null and a primitive', () => {
    expect(isObject({ a: 1 })).toBe(true)
    expect(isObject([])).toBe(true)
    expect(isObject(null)).toBe(false)
    expect(isObject('a')).toBe(false)
  })
})
