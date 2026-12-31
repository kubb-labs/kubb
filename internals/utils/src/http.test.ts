import { describe, expect, it, vi } from 'vitest'
import { post, retryAfterMs } from './http.ts'

describe('post', () => {
  it('sends an object as JSON and reads the JSON answer', async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ token: 'abc' }, { status: 201 }))

    await expect(post('https://studio.test/v1', { headers: { 'x-api-key': 'key' }, body: { a: 1 } })).resolves.toMatchObject({
      ok: true,
      status: 201,
      data: { token: 'abc' },
    })
    expect(fetchMock).toHaveBeenCalledWith('https://studio.test/v1', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'x-api-key': 'key' },
      body: '{"a":1}',
      redirect: 'error',
      signal: null,
    })
  })

  it('sends a FormData untouched, without a content type', async () => {
    using fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 202 }))
    const body = new FormData()

    await expect(post('https://studio.test/v1', { body })).resolves.toMatchObject({ ok: true, status: 202, data: undefined })
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ headers: {}, body })
  })

  it('answers a failing status without throwing, and a body that is not JSON as undefined', async () => {
    using _fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }))

    await expect(post('https://studio.test/v1', { body: {} })).resolves.toMatchObject({ ok: false, status: 502, data: undefined })
  })
})

describe('retryAfterMs', () => {
  it('reads delay-seconds as milliseconds', () => {
    expect(retryAfterMs(new Headers({ 'retry-after': ' 3 ' }))).toBe(3000)
  })

  it.each([[{}], [{ 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }], [{ 'retry-after': '1.5' }]])('gives undefined for %j', (init) => {
    expect(retryAfterMs(new Headers(init))).toBeUndefined()
  })
})
