import { beforeEach, describe, expect, it, vi } from 'vitest'
import { maskToken } from './logger.ts'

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

  it('renders the tag alone when there is no message', async () => {
    using error = vi.spyOn(console, 'error').mockImplementation(() => {})

    const { logger } = await import('./logger.ts')

    logger.error('runner:boot')

    expect(error).toHaveBeenCalledWith('[runner:boot]')
  })
})

describe('maskToken', () => {
  it('masks a long token in the message', () => {
    expect(maskToken({ message: 'Rejected abcdefgh12345678wxyz', token: 'abcdefgh12345678wxyz' })).toBe('Rejected abcdefgh…wxyz')
  })

  it('leaves a token of 12 characters or fewer as it is', () => {
    expect(maskToken({ message: 'Rejected short', token: 'short' })).toBe('Rejected short')
  })
})
