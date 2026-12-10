import { describe, expect, it } from 'vitest'
import { formatMs } from './time.ts'

describe('formatMs', () => {
  it.each([
    [0, '0ms'],
    [250, '250ms'],
    [1000, '1s'],
    [1500, '1.5s'],
    [36_000, '36s'],
    [90_000, '1m 30s'],
    [154_636, '2m 34s'],
    [3_723_000, '1h 2m 3s'],
  ])('formats %d ms as %s', (ms, expected) => {
    expect(formatMs(ms)).toBe(expected)
  })
})
