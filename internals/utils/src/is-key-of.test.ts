import { describe, expect, it } from 'vitest'
import { isKeyOf, keysOf, recordOf } from './is-key-of.ts'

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
