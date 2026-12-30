import { beforeEach, describe, expect, it, vi } from 'vitest'
import { maskToken, redactUrls } from './logger.ts'

beforeEach(() => {
  vi.resetModules()
})

describe('runner logger', () => {
  it('renders the tag, the message, and the context values that are set', async () => {
    using warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    // The logger binds the console methods when its module loads, so it loads after the spy.
    const { logger } = await import('./logger.ts')

    logger.warn('runner:boot', 'Started', { port: 3000, slug: 'brave-otter', skipped: undefined, empty: null })

    expect(warn).toHaveBeenCalledWith('[runner:boot] Started port=3000 slug="brave-otter"')
  })
})

describe('maskToken', () => {
  it('leaves a token of 12 characters or fewer as it is', () => {
    expect(maskToken({ message: 'Rejected short', token: 'short' })).toBe('Rejected short')
  })
})

describe('redactUrls', () => {
  it('drops the credentials, query string, and fragment of every URL in a message', () => {
    const message =
      "Cannot parse https://bucket.s3.amazonaws.com/openapi.yaml?X-Amz-Signature=abc&X-Amz-Credential=key#top as JSON or YAML, nor https://user:s@c'ret@example.com/a?sig=1"

    expect(redactUrls(message)).toBe('Cannot parse https://bucket.s3.amazonaws.com/openapi.yaml as JSON or YAML, nor https://example.com/a')
  })
})
