import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renewRunnerToken } from './pairing.ts'
import { REFRESH_WINDOW, startTokenRefresher, type TokenRefresherOptions } from './token-refresher.ts'

vi.mock('./pairing.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./pairing.ts')>()),
  renewRunnerToken: vi.fn(),
}))

const HOUR_MS = 60 * 60 * 1000

type Credentials = TokenRefresherOptions['credentials']

function setup({ credentials: initial, random = () => 0 }: { credentials: Partial<ReturnType<Credentials['get']>>; random?: () => number }) {
  vi.spyOn(Math, 'random').mockImplementation(random)
  let credentials: ReturnType<Credentials['get']> = { token: 'token-0', ...initial }
  const save = vi.fn<Credentials['save']>(async () => undefined)
  const warn = vi.fn()
  const controller = new AbortController()
  const options: TokenRefresherOptions = {
    studioUrl: 'https://studio.test',
    signal: controller.signal,
    warn,
    getMachineId: async () => 'machine-secret',
    credentials: {
      get: () => credentials,
      set: (refreshed) => {
        credentials = { ...credentials, ...refreshed }
      },
      save,
    },
  }
  return { options, warn, save, current: () => credentials }
}

const mcpToken = (issuedAt = Date.now()) => ({ issuedAt: new Date(issuedAt).toISOString(), expiresAt: new Date(issuedAt + HOUR_MS).toISOString() })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

describe('TokenRefresher', () => {
  it('schedules the next refresh from the new expires_in, not from a fixed interval', async () => {
    const { options, current } = setup({ credentials: mcpToken() })
    vi.mocked(renewRunnerToken).mockResolvedValueOnce({ token: 'token-1', expiresIn: 600 }).mockResolvedValueOnce({ token: 'token-2', expiresIn: 600 })
    const refresher = await startTokenRefresher(options)

    await vi.advanceTimersByTimeAsync(HOUR_MS * REFRESH_WINDOW.min)
    expect(current()).toMatchObject({ token: 'token-1', expiresAt: new Date(Date.now() + 600_000).toISOString() })

    // The new token lasts 10 minutes, so it is refreshed at 7 minutes.
    await vi.advanceTimersByTimeAsync(600_000 * REFRESH_WINDOW.min - 1_000)
    expect(renewRunnerToken).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(renewRunnerToken).toHaveBeenCalledTimes(2)
    expect(current().token).toBe('token-2')
    refresher.stop()
  })

  it('picks a new jitter for each token', async () => {
    const random = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(1)
    const { options } = setup({ credentials: mcpToken(), random })
    vi.mocked(renewRunnerToken).mockResolvedValue({ token: 'token-1', expiresIn: 3600 })
    const refresher = await startTokenRefresher(options)

    await vi.advanceTimersByTimeAsync(HOUR_MS * REFRESH_WINDOW.min)
    expect(renewRunnerToken).toHaveBeenCalledOnce()
    // The new token drew the top of the window, so it waits 85 percent of its hour.
    await vi.advanceTimersByTimeAsync(HOUR_MS * REFRESH_WINDOW.max - 1_000)
    expect(renewRunnerToken).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(renewRunnerToken).toHaveBeenCalledTimes(2)
    refresher.stop()
  })

  it('retries a failed refresh well before the token expires, and warns', async () => {
    const { options, warn, current } = setup({ credentials: mcpToken() })
    vi.mocked(renewRunnerToken).mockRejectedValueOnce(new Error('Studio is down')).mockResolvedValueOnce({ token: 'token-1', expiresIn: 3600 })
    const refresher = await startTokenRefresher(options)

    await vi.advanceTimersByTimeAsync(HOUR_MS * REFRESH_WINDOW.min)
    expect(warn).toHaveBeenCalledWith('Could not refresh the runner token: Studio is down')
    expect(current().token).toBe('token-0')

    await vi.advanceTimersByTimeAsync(60_000)
    expect(renewRunnerToken).toHaveBeenCalledTimes(2)
    expect(current().token).toBe('token-1')
    refresher.stop()
  })

  it('keeps refreshing a token without an expiry once a day, and drops a stale expiry', async () => {
    const { options, current } = setup({ credentials: { issuedAt: new Date().toISOString() } })
    vi.mocked(renewRunnerToken).mockResolvedValue({ token: 'token-1' })
    const refresher = await startTokenRefresher(options)

    await vi.advanceTimersByTimeAsync(24 * HOUR_MS - 1_000)
    expect(renewRunnerToken).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(renewRunnerToken).toHaveBeenCalledOnce()
    expect(current().expiresAt).toBeUndefined()
    refresher.stop()
  })

  it('keeps renewing while a credential write is pending, and writes the tokens in order', async () => {
    const { options, save, current } = setup({ credentials: mcpToken() })
    const firstWrite = Promise.withResolvers<void>()
    save.mockReturnValueOnce(firstWrite.promise)
    vi.mocked(renewRunnerToken).mockResolvedValueOnce({ token: 'token-1', expiresIn: 600 }).mockResolvedValueOnce({ token: 'token-2', expiresIn: 600 })
    const refresher = await startTokenRefresher(options)

    await vi.advanceTimersByTimeAsync(HOUR_MS * REFRESH_WINDOW.min)
    // The first write is still waiting, as on a keychain prompt, yet the next renewal runs on time.
    await vi.advanceTimersByTimeAsync(600_000 * REFRESH_WINDOW.min)
    expect(renewRunnerToken).toHaveBeenCalledTimes(2)
    expect(current().token).toBe('token-2')
    expect(save).toHaveBeenCalledOnce()

    firstWrite.resolve()
    await refresher.written()
    expect(save.mock.calls.map(([{ token }]) => token)).toStrictEqual(['token-1', 'token-2'])
    refresher.stop()
  })

  it('names every replaced token to the next write, since a failed one leaves an older token on disk', async () => {
    const { options, save, warn } = setup({ credentials: mcpToken() })
    save.mockRejectedValueOnce(new Error('keychain locked'))
    vi.mocked(renewRunnerToken).mockResolvedValueOnce({ token: 'token-1', expiresIn: 600 }).mockResolvedValueOnce({ token: 'token-2', expiresIn: 600 })
    const refresher = await startTokenRefresher(options)

    await vi.advanceTimersByTimeAsync(HOUR_MS * REFRESH_WINDOW.min)
    await refresher.written()
    expect(warn).toHaveBeenCalledWith('Could not store the refreshed token: keychain locked')

    await vi.advanceTimersByTimeAsync(600_000 * REFRESH_WINDOW.min)
    await refresher.written()
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ token: 'token-2' }), ['token-0', 'token-1'])
    refresher.stop()
  })

  it('starts without waiting for the first write', async () => {
    const { options, save } = setup({ credentials: mcpToken(Date.now() - 0.9 * HOUR_MS) })
    save.mockReturnValueOnce(new Promise(() => {}))
    vi.mocked(renewRunnerToken).mockResolvedValue({ token: 'token-1', expiresIn: 3600 })

    const refresher = await startTokenRefresher(options)

    expect(renewRunnerToken).toHaveBeenCalledOnce()
    refresher.stop()
  })

  it('stops scheduling once stopped', async () => {
    const { options } = setup({ credentials: mcpToken() })
    const refresher = await startTokenRefresher(options)
    refresher.stop()

    await vi.advanceTimersByTimeAsync(2 * HOUR_MS)

    expect(renewRunnerToken).not.toHaveBeenCalled()
  })
})
