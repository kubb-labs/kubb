import { describe, expect, it } from 'vitest'
import { isKeyOf } from './is-key-of.ts'

describe('isKeyOf', () => {
  it('accepts an own key and refuses any other, inherited ones included', () => {
    const levels = { info: 3, debug: 5 }

    expect(isKeyOf(levels, 'info')).toBe(true)
    expect(isKeyOf(levels, 'verbose')).toBe(false)
    expect(isKeyOf(levels, 'toString')).toBe(false)
  })
})
