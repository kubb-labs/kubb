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

  describe('with a presigned URL', () => {
    const presigned = 'https://bucket.s3.amazonaws.com/openapi.json?X-Amz-Signature=secret-signature&X-Amz-Credential=key#part'

    it('fetches the full URL', async () => {
      using fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok())

      await resolveSource(presigned)

      expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(presigned)
    })

    it('keeps the query string and fragment out of an unreachable error', async () => {
      using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'))
      const error = (await resolveSource(presigned).catch((caught: unknown) => caught)) as Error

      expect(error.message).toContain('https://bucket.s3.amazonaws.com/openapi.json')
      expect(error.message).not.toMatch(/secret-signature|X-Amz|#part/)
    })

    it('keeps the query string out of an HTTP error', async () => {
      using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 403 }))
      const error = (await resolveSource(presigned).catch((caught: unknown) => caught)) as Error

      expect(error.message).toContain('https://bucket.s3.amazonaws.com/openapi.json')
      expect(error.message).not.toMatch(/secret-signature|X-Amz/)
    })

    it('keeps the query string out of a parse error', async () => {
      using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{ not: [valid', { status: 200 }))
      const error = (await resolveSource(presigned).catch((caught: unknown) => caught)) as Error

      expect(error.message).toContain('https://bucket.s3.amazonaws.com/openapi.json')
      expect(error.message).not.toMatch(/secret-signature|X-Amz/)
    })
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

  it('keeps the file system error as the cause, so its code says why the file cannot be read', async () => {
    const error = await assertInputExists('/no/such/dir/openapi.yaml').catch((thrown: unknown) => thrown)

    expect(Diagnostics.isError(error) && error.diagnostic.cause).toMatchObject({ code: 'ENOENT' })
  })
})

describe('Kubb Studio S3 input', () => {
  const input = 's3+0b7e4c1a-2f3d-4e5f-8a9b-1c2d3e4f5a6b/specs/petstore.yaml'

  it.each([
    ['assertInputExists', () => assertInputExists(input)],
    ['resolveSource', () => resolveSource(input)],
    ['assertInputExists with a path core resolved', () => assertInputExists(`/home/me/app/${input}`)],
  ])('%s explains that only Studio runs can read it', async (_name, run) => {
    try {
      await run()
      expect.unreachable('expected an error')
    } catch (error) {
      expect(codeOf(error)).toBe(Diagnostics.code.inputNotFound)
      expect(Diagnostics.isError(error) && error.diagnostic.message).toContain('points at an S3 bucket in Kubb Studio')
      expect(Diagnostics.isError(error) && error.diagnostic.help).toContain('Run it from Studio')
    }
  })
})
