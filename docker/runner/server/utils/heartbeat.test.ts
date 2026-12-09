import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHeartbeat } from './heartbeat.ts'
import { logger } from './logger.ts'

const FIVE_MINUTES_MS = 5 * 60_000
const url = 'https://monitor.test/ping/secret'
const fetchMock = vi.fn<typeof fetch>()

let shutdown: AbortController

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(logger, 'warn').mockImplementation(() => {})
  fetchMock.mockResolvedValue(new Response(null, { status: 200 }))
  shutdown = new AbortController()
})

afterEach(() => {
  shutdown.abort()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  fetchMock.mockReset()
})

describe('createHeartbeat', () => {
  it('pings the monitoring URL every five minutes', async () => {
    createHeartbeat({ url, signal: shutdown.signal }).start()

    expect(fetchMock).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2 * FIVE_MINUTES_MS)

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenCalledWith(url, { signal: expect.any(AbortSignal) })
    expect(logger.warn).not.toHaveBeenCalled()
  })

  it('pings nothing without a URL', async () => {
    createHeartbeat({ url: undefined, signal: shutdown.signal }).start()

    await vi.advanceTimersByTimeAsync(FIVE_MINUTES_MS)

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('stops when the signal aborts', async () => {
    createHeartbeat({ url, signal: shutdown.signal }).start()

    shutdown.abort()
    await vi.advanceTimersByTimeAsync(FIVE_MINUTES_MS)

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('warns with the status when the monitor answers with an error', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }))
    createHeartbeat({ url, signal: shutdown.signal }).start()

    await vi.advanceTimersByTimeAsync(FIVE_MINUTES_MS)

    expect(logger.warn).toHaveBeenCalledWith('runner:heartbeat', 'Monitoring ping failed', { message: 'HTTP 503' })
  })

  it('warns with the error name only, so the monitoring URL stays out of the log', async () => {
    fetchMock.mockRejectedValue(new TypeError(`fetch failed for ${url}`))
    createHeartbeat({ url, signal: shutdown.signal }).start()

    await vi.advanceTimersByTimeAsync(FIVE_MINUTES_MS)

    expect(logger.warn).toHaveBeenCalledWith('runner:heartbeat', 'Monitoring ping failed', { message: 'TypeError' })
  })
})
