import { describe, expect, it } from 'vitest'
import { resolveDateTypeValue } from './parser-options.ts'

describe('resolveDateTypeValue', () => {
  it('reads the matching key from the object form, defaulting an omitted key to string', () => {
    expect(resolveDateTypeValue({ dateTime: 'date' }, 'date-time')).toBe('date')
    expect(resolveDateTypeValue({ dateTime: 'date' }, 'date')).toBe('string')
    expect(resolveDateTypeValue({ date: false, time: 'date' }, 'date')).toBe(false)
    expect(resolveDateTypeValue({ date: false, time: 'date' }, 'time')).toBe('date')
  })
})
