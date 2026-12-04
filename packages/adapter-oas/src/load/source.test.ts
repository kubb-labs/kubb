import { describe, expect, it, vi } from 'vitest'
import { Diagnostics } from '@kubb/kit'
import { assertInputExists, resolveSource } from './source.ts'

function codeOf(error: unknown): string | undefined {
  return Diagnostics.isError(error) ? error.diagnostic.code : undefined
}

describe('resolveSource', () => {
  it.each([
    [401, 'Kubb sends no credentials'],
    [404, 'Open it in a browser'],
    [418, 'Open the URL in a browser'],
    [503, 'The server failed while serving the document'],
  ])('reports HTTP %i as an input-request-failed diagnostic naming the URL', async (status, help) => {
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nope', { status }))
    const url = 'https://specs.example.com/schemas/Pet.yaml'

    try {
      await resolveSource(url)
      expect.unreachable('expected resolveSource to throw')
    } catch (error) {
      expect(codeOf(error)).toBe(Diagnostics.code.inputRequestFailed)
      expect(Diagnostics.isError(error) && error.diagnostic.message).toContain(`HTTP ${status}`)
      expect(Diagnostics.isError(error) && error.diagnostic.message).toContain(url)
      expect(Diagnostics.isError(error) && error.diagnostic.help).toContain(help)
    }
  })

  it('reports an unreachable host as an input-unreachable diagnostic carrying the connection reason', async () => {
    const failure = new TypeError('fetch failed', { cause: new AggregateError([new Error('connect ECONNREFUSED 127.0.0.1:8000')], '') })
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(failure)

    try {
      await resolveSource('http://localhost:8000/api/schema/')
      expect.unreachable('expected resolveSource to throw')
    } catch (error) {
      expect(codeOf(error)).toBe(Diagnostics.code.inputUnreachable)
      expect(Diagnostics.isError(error) && error.diagnostic.message).toBe('Cannot reach http://localhost:8000/api/schema/: connect ECONNREFUSED 127.0.0.1:8000')
    }
  })

  it('stops reading a body that declares more than the cap in content-length', async () => {
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200, headers: { 'content-length': '2048' } }))

    await expect(resolveSource('https://specs.example.com/openapi.json', { maxBytes: 1024 })).rejects.toSatisfy(
      (error) => codeOf(error) === Diagnostics.code.inputRequestFailed,
    )
  })

  it('stops reading a body that grows past the cap without content-length', async () => {
    const chunk = new TextEncoder().encode('x'.repeat(512))
    let pulls = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++
        controller.enqueue(chunk)
      },
    })
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status: 200 }))

    await expect(resolveSource('https://specs.example.com/openapi.json', { maxBytes: 1024 })).rejects.toThrow(/more than/)
    expect(pulls).toBeLessThan(10)
  })

  it('reads a body that fits the cap', async () => {
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"openapi":"3.1.0"}', { status: 200 }))

    await expect(resolveSource('https://specs.example.com/openapi.json', { maxBytes: 1024 })).resolves.toStrictEqual({ openapi: '3.1.0' })
  })

  it.each([
    {
      title: 'a JSON document via the JSON.parse fast path',
      body: JSON.stringify({ openapi: '3.1.0', paths: {} }),
      url: 'https://specs.example.com/openapi.json',
    },
    {
      title: 'a YAML document that JSON.parse rejects via the YAML parser',
      body: "openapi: '3.1.0'\npaths: {}\n",
      url: 'https://specs.example.com/openapi.yaml',
    },
  ])('parses $title', async ({ body, url }) => {
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status: 200 }))

    await expect(resolveSource(url)).resolves.toStrictEqual({ openapi: '3.1.0', paths: {} })
  })

  it('keeps the YAML parser, and its duplicate-key error, for a .yaml URL with a query string', async () => {
    const body = '{"openapi":"3.1.0","paths":{"/pets":{},"/pets":{}}}'
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status: 200 }))

    const error = await resolveSource('https://specs.example.com/openapi.yaml?rev=1').catch((caught: unknown) => caught)

    expect(Diagnostics.isError(error) && error.diagnostic.code).toBe(Diagnostics.code.invalidDocument)
  })
})

describe('resolveSource requests', () => {
  const url = 'https://specs.example.com/openapi.json'
  const ok = () => new Response('{"openapi":"3.1.0"}', { status: 200 })

  it('passes a signal that a canceled build aborts', async () => {
    using fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok())
    const controller = new AbortController()

    await resolveSource(url, { signal: controller.signal })
    const init = fetchSpy.mock.calls[0]?.[1]
    controller.abort()

    expect(init?.signal?.aborted).toBe(true)
  })

  it('requests through the given fetch instead of the global one', async () => {
    using globalSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok())
    const scoped = vi.fn(async (_input: string | URL, _init?: RequestInit) => ok())

    await expect(resolveSource(url, { fetch: scoped as unknown as typeof fetch })).resolves.toStrictEqual({ openapi: '3.1.0' })

    expect(scoped).toHaveBeenCalledOnce()
    expect(globalSpy).not.toHaveBeenCalled()
  })

  it('reports a body that fails after the headers as an unreachable input', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.error(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
      },
    })
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status: 200 }))

    expect(codeOf(await resolveSource(url).catch((caught: unknown) => caught))).toBe(Diagnostics.code.inputUnreachable)
  })

  it('rethrows the cancel reason instead of reporting the host as unreachable', async () => {
    const controller = new AbortController()
    const reason = new Error('canceled')
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      controller.abort(reason)
      throw new DOMException('aborted', 'AbortError')
    })

    await expect(resolveSource(url, { signal: controller.signal })).rejects.toBe(reason)
  })
})

describe('assertInputExists', () => {
  it('skips the check for an http(s) URL', async () => {
    await expect(assertInputExists('https://specs.example.com/openapi.yaml')).resolves.toBeUndefined()
  })

  it('reports a missing Windows-style absolute path instead of treating it as a URL', async () => {
    try {
      await assertInputExists('C:\\specs\\missing.yaml')
      expect.unreachable('expected assertInputExists to throw')
    } catch (error) {
      expect(codeOf(error)).toBe(Diagnostics.code.inputNotFound)
    }
  })
})
