import { describe, expect, it } from 'vitest'
import { isKeyOf, isObject, isRecord, keysOf, recordOf } from './object.ts'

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

describe('isKeyOf', () => {
  it('accepts an own key and refuses any other, inherited ones included', () => {
    const levels = { info: 3, debug: 5 }

    expect(isKeyOf(levels, 'info')).toBe(true)
    expect(isKeyOf(levels, 'verbose')).toBe(false)
    expect(isKeyOf(levels, 'toString')).toBe(false)
  })
})

describe('keysOf', () => {
  it('lists the own keys in order', () => {
    expect(keysOf({ info: 3, debug: 5 })).toEqual(['info', 'debug'])
    expect(keysOf({})).toEqual([])
  })
})

describe('recordOf', () => {
  it('holds one entry per key', () => {
    expect(recordOf(['read', 'write'], (key) => key === 'read')).toEqual({ read: true, write: false })
    expect(recordOf([], () => 1)).toEqual({})
  })
})
