import { describe, expect, it } from 'vitest'
import { defined } from './defined.ts'

describe('defined', () => {
  it('returns a value that is there, falsy ones included', () => {
    expect(defined('a')).toBe('a')
    expect(defined(0)).toBe(0)
    expect(defined('')).toBe('')
    expect(defined(false)).toBe(false)
  })

  it('throws on undefined and null, with the hint when one is given', () => {
    expect(() => defined(undefined)).toThrow('Expected a value')
    expect(() => defined(null, 'parts is not empty')).toThrow('Expected a value: parts is not empty')
  })
})
