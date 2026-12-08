import { afterEach, describe, expect, it, vi } from 'vitest'
import { pushInput } from './push.ts'

const options = { apiKey: 'kubb_api_key', runner: 'runner-1', input: 'openapi: 3.0.3\n', studioUrl: 'https://studio.test' }
const run = { id: 'run-1', status: 'queued', runner: { id: 'runner-1', slug: 'petstore', type: 'managed' } }

afterEach(() => {
  vi.useRealTimers()
})

describe('pushInput', () => {
  it('sends the document to the runner input route with the API key and returns the run', async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ run }, { status: 202 }))

    await expect(pushInput({ ...options, config: 'pets' })).resolves.toStrictEqual(run)

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.studio.test/v1/runners/runner-1/input')
    expect(init.method).toBe('PUT')
    expect(new Headers(init.headers).get('x-api-key')).toBe('kubb_api_key')
    expect(init.redirect).toBe('error')
    expect(JSON.parse(String(init.body))).toStrictEqual({ input: 'openapi: 3.0.3\n', config: 'pets' })
  })

  it('refuses a plaintext Studio URL before it sends the key', async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch')

    await expect(pushInput({ ...options, studioUrl: 'http://studio.test' })).rejects.toThrow('Refusing to reach Kubb Studio')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends the same call again after Retry-After when the runner is busy', async () => {
    vi.useFakeTimers()
    using fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ message: 'Runner is busy' }, { status: 429, headers: { 'retry-after': '3' } }))
      .mockResolvedValueOnce(Response.json({ run }, { status: 202 }))

    const pushed = pushInput(options)
    await vi.advanceTimersByTimeAsync(2_999)
    expect(fetchMock).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1)

    await expect(pushed).resolves.toStrictEqual(run)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('waits the whole Retry-After, also past 30 seconds', async () => {
    vi.useFakeTimers()
    using fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({ message: 'Runner is busy' }, { status: 429, headers: { 'retry-after': '60' } }))
      .mockResolvedValueOnce(Response.json({ run }, { status: 202 }))

    const pushed = pushInput(options)
    await vi.advanceTimersByTimeAsync(59_999)
    expect(fetchMock).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1)

    await expect(pushed).resolves.toStrictEqual(run)
  })

  it('gives up at once when Retry-After is longer than five minutes', async () => {
    using fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(Response.json({ message: 'Runner is busy' }, { status: 429, headers: { 'retry-after': '600' } }))

    await expect(pushInput(options)).rejects.toThrow('Kubb Studio refused the push (status 429): Runner is busy.')
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('gives up on a runner that stays busy for five minutes', async () => {
    vi.useFakeTimers()
    using _ = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({ message: 'Runner is busy' }, { status: 429, headers: { 'retry-after': '30' } }))

    const pushed = expect(pushInput(options)).rejects.toThrow('Kubb Studio refused the push (status 429): Runner is busy.')
    await vi.advanceTimersByTimeAsync(5 * 60_000)

    await pushed
  })

  it('fails with the reason of a runner that does not allow saving the input', async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ message: 'Saving the input is not allowed' }, { status: 409 }))

    await expect(pushInput(options)).rejects.toMatchObject({
      message: 'Kubb Studio refused the push (status 409): Saving the input is not allowed.',
    })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('fails when Studio answers without a run', async () => {
    using _ = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({}, { status: 202 }))

    await expect(pushInput(options)).rejects.toThrow('Kubb Studio returned no run (status 202)')
  })
})
