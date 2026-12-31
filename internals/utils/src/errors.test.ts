import { describe, expect, it } from 'vitest'
import { describeFetchFailure, getErrorCode } from './errors.ts'

describe('describeFetchFailure', () => {
  const refused = new Error('connect ECONNREFUSED 127.0.0.1:8000')

  it.each([
    ['the cause of a failed fetch', new TypeError('fetch failed', { cause: refused }), refused.message],
    ['the first attempt of a host with several addresses', new TypeError('fetch failed', { cause: new AggregateError([refused]) }), refused.message],
    ['the error itself when its cause has no message', new TypeError('fetch failed', { cause: new Error('') }), 'fetch failed'],
  ])('returns %s', (_name, error, expected) => {
    expect(describeFetchFailure(error)).toBe(expected)
  })

  it('leaves the credentials out of a URL the error quotes', async () => {
    const error = await fetch('https://user:hunter2@example.test/openapi.yaml').catch((caught: unknown) => caught)

    expect((error as Error).message).toContain('hunter2')
    expect(describeFetchFailure(error)).toContain('https://example.test/openapi.yaml')
    expect(describeFetchFailure(error)).not.toContain('hunter2')
  })
})

describe('getErrorCode', () => {
  it('reads the code of a Node system error', () => {
    expect(getErrorCode(Object.assign(new Error('missing'), { code: 'ENOENT' }))).toBe('ENOENT')
  })

  it('gives undefined for a value without a string code', () => {
    expect(getErrorCode(new Error('plain'))).toBeUndefined()
    expect(getErrorCode({ code: 404 })).toBeUndefined()
    expect(getErrorCode(undefined)).toBeUndefined()
    expect(getErrorCode('ENOENT')).toBeUndefined()
  })
})
