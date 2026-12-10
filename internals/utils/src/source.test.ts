import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { assertInputExists, isAccessRefused, readSourceText } from './source.ts'

function codeOf(error: unknown): string | undefined {
  return (error as { diagnostic?: { code?: string } } | null)?.diagnostic?.code
}

describe('source reading', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    [401, 'Kubb sends no credentials'],
    [404, 'confirm it serves the Arazzo document'],
    [418, 'URL that serves the Arazzo document'],
    [503, 'The server failed while serving the document'],
  ])('reports HTTP %i as KUBB_INPUT_REQUEST_FAILED naming the URL and docLabel', async (status, help) => {
    const url = 'https://specs.example.com/spec.yaml'
    const fetch = vi.fn(async () => new Response('nope', { status }))
    const err = await readSourceText(url, { docLabel: 'Arazzo', fetch }).catch((caught: unknown) => caught)

    expect(codeOf(err)).toBe('KUBB_INPUT_REQUEST_FAILED')
    expect((err as Error).message).toContain(`HTTP ${status}`)
    expect((err as Error).message).toContain(url)
    expect((err as { diagnostic?: { help?: string } }).diagnostic?.help).toContain(help)
  })

  it('unwraps nested network errors, respects AbortSignal, and propagates access refusals', async () => {
    const url = 'https://specs.example.com/spec.yaml'
    const connFailure = new TypeError('fetch failed', { cause: new AggregateError([new Error('connect ECONNREFUSED 127.0.0.1:8000')], '') })
    const failingFetch = vi.fn(async () => {
      throw connFailure
    })
    const unreachableErr = await readSourceText(url, { fetch: failingFetch }).catch((caught: unknown) => caught)
    expect(codeOf(unreachableErr)).toBe('KUBB_INPUT_UNREACHABLE')
    expect((unreachableErr as Error).message).toBe(`Cannot reach ${url}: connect ECONNREFUSED 127.0.0.1:8000`)

    const refused = Object.assign(new Error('refused'), { diagnostic: { code: 'KUBB_ACCESS_REFUSED' } })
    expect(isAccessRefused(refused)).toBe(true)
    expect(isAccessRefused(new Error('plain'))).toBe(false)
    await expect(
      readSourceText(url, {
        fetch: async () => {
          throw refused
        },
      }),
    ).rejects.toBe(refused)

    const controller = new AbortController()
    let seenSignal: AbortSignal | undefined
    const signalFetch = vi.fn(async (_url: URL, init: { signal: AbortSignal }) => {
      seenSignal = init.signal
      controller.abort(new Error('canceled'))
      throw new DOMException('Aborted', 'AbortError')
    })
    await expect(readSourceText(url, { signal: controller.signal, fetch: signalFetch })).rejects.toThrow('canceled')
    expect(seenSignal?.aborted).toBe(true)
  })

  it('uses custom local read hook and validates local input existence', async () => {
    const read = vi.fn(async (target: string) => `content:${target}`)
    await expect(readSourceText('/tmp/spec.yaml', { read })).resolves.toBe('content:/tmp/spec.yaml')

    await expect(assertInputExists('https://specs.example.com/spec.yaml')).resolves.toBeUndefined()
    const missingErr = await assertInputExists('/nonexistent/kubb/missing.yaml').catch((caught: unknown) => caught)
    expect(codeOf(missingErr)).toBe('KUBB_INPUT_NOT_FOUND')

    const dir = mkdtempSync(path.join(tmpdir(), 'kubb-src-'))
    try {
      const existing = path.join(dir, 'ok.yaml')
      writeFileSync(existing, 'ok')
      await expect(assertInputExists(existing)).resolves.toBeUndefined()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
