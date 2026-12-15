import { describe, expect, it } from 'vitest'
import { retryAfterMs } from './retryAfter.ts'

describe('retryAfterMs', () => {
  it('reads delay-seconds as milliseconds', () => {
    expect(retryAfterMs(new Headers({ 'retry-after': ' 3 ' }))).toBe(3000)
  })

  it.each([[{}], [{ 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }], [{ 'retry-after': '-1' }], [{ 'retry-after': '1.5' }]])(
    'gives undefined for %j',
    (init) => {
      expect(retryAfterMs(new Headers(init))).toBeUndefined()
    },
  )
})
