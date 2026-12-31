import { describe, expect, it, vi } from 'vitest'
import { Diagnostics } from '@kubb/core'
import { assertInputExists, loadSource, parseYaml } from './source.ts'
import { locate } from './source-locator.ts'

function codeOf(error: unknown): string | undefined {
  return Diagnostics.isError(error) ? error.diagnostic.code : undefined
}

describe('loadSource', () => {
  it.each([
    [401, 'Kubb sends no credentials'],
    [404, 'Open it in a browser'],
  ])('reports HTTP %i as an input-request-failed diagnostic naming the URL', async (status, help) => {
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nope', { status }))
    const url = 'https://specs.example.com/schemas/Pet.yaml'

    const error = await loadSource(url).catch((caught: unknown) => caught)

    expect(codeOf(error)).toBe(Diagnostics.code.inputRequestFailed)
    expect(Diagnostics.isError(error) && error.diagnostic.message).toContain(`HTTP ${status}`)
    expect(Diagnostics.isError(error) && error.diagnostic.message).toContain(url)
    expect(Diagnostics.isError(error) && error.diagnostic.help).toContain(help)
  })

  it('reports an unreachable host as an input-unreachable diagnostic carrying the connection reason', async () => {
    const failure = new TypeError('fetch failed', { cause: new AggregateError([new Error('connect ECONNREFUSED 127.0.0.1:8000')], '') })
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(failure)

    const error = await loadSource('http://localhost:8000/api/schema/').catch((caught: unknown) => caught)

    expect(codeOf(error)).toBe(Diagnostics.code.inputUnreachable)
    expect(Diagnostics.isError(error) && error.diagnostic.message).toBe('Cannot reach http://localhost:8000/api/schema/: connect ECONNREFUSED 127.0.0.1:8000')
  })

  it('keeps the YAML parser, and its duplicate-key error, for a .yaml URL with a query string', async () => {
    const body = '{"openapi":"3.1.0","paths":{"/pets":{},"/pets":{}}}'
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status: 200 }))

    const error = await loadSource('https://specs.example.com/openapi.yaml?rev=1').catch((caught: unknown) => caught)

    expect(Diagnostics.isError(error) && error.diagnostic.code).toBe(Diagnostics.code.invalidDocument)
  })
})

describe('loadSource requests', () => {
  const url = 'https://specs.example.com/openapi.json'
  const ok = () => new Response('{"openapi":"3.1.0"}', { status: 200 })

  it('passes a signal that a canceled build aborts', async () => {
    using fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok())
    const controller = new AbortController()

    await loadSource(url, { signal: controller.signal })
    const init = fetchSpy.mock.calls[0]?.[1]
    controller.abort()

    expect(init?.signal?.aborted).toBe(true)
  })

  it('reports a body that fails after the headers as an unreachable input', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.error(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
      },
    })
    using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status: 200 }))

    expect(codeOf(await loadSource(url).catch((caught: unknown) => caught))).toBe(Diagnostics.code.inputUnreachable)
  })

  describe('with a presigned URL', () => {
    const presigned = 'https://bucket.s3.amazonaws.com/openapi.json?X-Amz-Signature=secret-signature&X-Amz-Credential=key#part'

    it('fetches the full URL', async () => {
      using fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ok())

      await loadSource(presigned)

      expect(fetchSpy.mock.calls[0]?.[0]).toStrictEqual(new URL(presigned))
    })

    it('keeps the query string and fragment out of an unreachable error', async () => {
      using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'))
      const error = (await loadSource(presigned).catch((caught: unknown) => caught)) as Error

      expect(error.message).toContain('https://bucket.s3.amazonaws.com/openapi.json')
      expect(error.message).not.toMatch(/secret-signature|X-Amz|#part/)
    })

    it('keeps the query string out of an HTTP error', async () => {
      using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 403 }))
      const error = (await loadSource(presigned).catch((caught: unknown) => caught)) as Error

      expect(error.message).toContain('https://bucket.s3.amazonaws.com/openapi.json')
      expect(error.message).not.toMatch(/secret-signature|X-Amz/)
    })

    it('keeps the query string out of a parse error', async () => {
      using _fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{ not: [valid', { status: 200 }))
      const error = (await loadSource(presigned).catch((caught: unknown) => caught)) as Error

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

    await expect(loadSource(url, { signal: controller.signal })).rejects.toBe(reason)
  })
})

describe('assertInputExists', () => {
  it('skips the check for an http(s) URL', async () => {
    await expect(assertInputExists('https://specs.example.com/openapi.yaml')).resolves.toBeUndefined()
  })

  it('reports a missing Windows-style absolute path instead of treating it as a URL', async () => {
    const error = await assertInputExists('C:\\specs\\missing.yaml').catch((caught: unknown) => caught)

    expect(codeOf(error)).toBe(Diagnostics.code.inputNotFound)
  })

  it('keeps the file system error as the cause, so its code says why the file cannot be read', async () => {
    const error = await assertInputExists('/no/such/dir/openapi.yaml').catch((thrown: unknown) => thrown)

    expect(Diagnostics.isError(error) && error.diagnostic.cause).toMatchObject({ code: 'ENOENT' })
  })

  it('says that the input is a folder', async () => {
    await expect(assertInputExists(import.meta.dirname)).rejects.toMatchObject({
      message: `The \`input\` is a folder, not a file: ${import.meta.dirname}`,
      diagnostic: { code: 'KUBB_INPUT_NOT_FOUND' },
    })
  })
})

describe('Kubb Studio S3 input', () => {
  const input = 's3+0b7e4c1a-2f3d-4e5f-8a9b-1c2d3e4f5a6b/specs/petstore.yaml'

  it.each([
    ['assertInputExists', () => assertInputExists(input)],
    ['assertInputExists with a path core resolved', () => assertInputExists(`/home/me/app/${input}`)],
  ])('%s explains that only Studio runs can read it', async (_name, run) => {
    const error = await run().catch((caught: unknown) => caught)

    expect(codeOf(error)).toBe(Diagnostics.code.inputNotFound)
    expect(Diagnostics.isError(error) && error.diagnostic.message).toContain('points at an S3 bucket in Kubb Studio')
    expect(Diagnostics.isError(error) && error.diagnostic.help).toContain('Run it from Studio')
  })
})

describe('parseYaml', () => {
  it('remembers a JSON source, so locating in it does not parse the whole text again', () => {
    const data = '{"info": {"title": "Pets"}}'
    const options = { origin: 'pets.json', help: '', remember: true }
    const parse = vi.spyOn(JSON, 'parse')
    try {
      expect(parseYaml(data, options)).toStrictEqual({ info: { title: 'Pets' } })
      parse.mockClear()

      expect(locate(data, { kind: 'schema', pointer: '#/info/title' })).toStrictEqual({ start: 10, end: 17 })
      expect(parse).not.toHaveBeenCalledWith(data)
    } finally {
      parse.mockRestore()
    }
  })
})
