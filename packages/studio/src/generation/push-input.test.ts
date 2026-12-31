import { Diagnostics } from '@kubb/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pushInput } from './push-input.ts'

const options = { apiKey: 'kubb_api_key', runner: 'runner-1', input: 'openapi: 3.0.3\n', studioUrl: 'https://studio.test' }
const run = { id: 'run-1', status: 'queued', runner: { id: 'runner-1', slug: 'petstore', type: 'managed' } }

afterEach(() => {
  vi.useRealTimers()
})

describe('pushInput', () => {
  it('sends the document to the runner input route with the API key and returns the run', async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ run }, { status: 202 }))

    await expect(pushInput({ ...options, entry: 'pets' })).resolves.toStrictEqual(run)

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.studio.test/v1/runners/runner-1/push')
    expect(init.method).toBe('POST')
    expect(new Headers(init.headers).get('x-api-key')).toBe('kubb_api_key')
    expect(init.redirect).toBe('error')
    expect(JSON.parse(init.body as string)).toStrictEqual({ input: 'openapi: 3.0.3\n', entry: 'pets' })
  })

  it('leaves out the optional fields of the run that Studio sends as null', async () => {
    using _ = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ run: { id: 'run-1', status: 'started', queuePosition: null, runner: null } }))

    await expect(pushInput(options)).resolves.toStrictEqual({ id: 'run-1', status: 'started' })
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

  it('gives up on a runner that stays busy for five minutes', async () => {
    vi.useFakeTimers()
    using _ = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => Response.json({ message: 'Runner is busy' }, { status: 429, headers: { 'retry-after': '30' } }))

    await Promise.all([
      expect(pushInput(options)).rejects.toThrow('Kubb Studio refused the push (status 429): Runner is busy.'),
      vi.advanceTimersByTimeAsync(5 * 60_000),
    ])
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

  it('reports a push that Studio does not answer in time', async () => {
    const timeout = new AbortController()
    using _timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal)
    using _ = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      timeout.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
      throw timeout.signal.reason
    })

    await expect(pushInput(options)).rejects.toMatchObject({
      diagnostic: { code: 'KUBB_INPUT_REQUEST_FAILED', message: 'Kubb Studio did not answer the push within 60 seconds' },
    })
  })

  it('names the cause when Studio cannot be reached', async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 127.0.0.1:443') }))

    await expect(pushInput(options)).rejects.toMatchObject({
      diagnostic: { code: 'KUBB_INPUT_REQUEST_FAILED', message: 'Could not reach Kubb Studio to push the spec: connect ECONNREFUSED 127.0.0.1:443' },
    })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('does not report a push that the caller canceled as a Studio failure', async () => {
    const caller = new AbortController()
    using _ = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      caller.abort()
      throw caller.signal.reason
    })

    const error = await pushInput({ ...options, signal: caller.signal }).catch((caught: unknown) => caught)

    expect(Diagnostics.isError(error)).toBe(false)
    expect(error).toHaveProperty('cause.name', 'AbortError')
  })
})
