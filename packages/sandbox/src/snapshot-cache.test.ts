import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchSnapshot } from './snapshot-cache.ts'

const BUILD = '/sandbox/5.39.0/kubb.snap.gz'
const OLD_BUILD = '/sandbox/5.38.0/kubb.snap.gz'

function absolute(url: string): string {
  return new URL(url, 'https://studio.test/').href
}

/** Cache Storage as the browser keeps it: one cache of responses by URL. */
function fakeCaches() {
  const entries = new Map<string, Response>()
  const cache = {
    match: async (url: string) => entries.get(absolute(url))?.clone(),
    put: async (url: string, response: Response) => void entries.set(absolute(url), new Response(await response.arrayBuffer(), response)),
    keys: async () => [...entries.keys()].map((url) => new Request(url)),
    delete: async (request: Request) => entries.delete(request.url),
  }
  vi.stubGlobal('caches', { open: async () => cache })

  return entries
}

/** Lets the copy that `fetchSnapshot` writes in the background finish. */
function settle(): Promise<unknown> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe('fetchSnapshot', () => {
  beforeEach(() => vi.stubGlobal('location', { href: 'https://studio.test/runners/sandbox/editor' }))
  afterEach(() => vi.unstubAllGlobals())

  it('downloads the snapshot once and answers the next start from this device, dropping older builds', async () => {
    const entries = fakeCaches()
    entries.set(absolute(OLD_BUILD), new Response('old'))
    const network = vi.fn(async () => new Response('snapshot', { headers: { 'content-length': '8' } }))
    vi.stubGlobal('fetch', network)

    const first = await fetchSnapshot({ url: BUILD })
    expect(first.kept).toBe(false)
    expect(await first.response.text()).toBe('snapshot')
    await settle()
    const again = await fetchSnapshot({ url: BUILD })

    expect(again.kept).toBe(true)
    expect(await again.response.text()).toBe('snapshot')
    expect(again.response.headers.get('content-length')).toBe('8')
    expect(network).toHaveBeenCalledOnce()
    expect([...entries.keys()]).toStrictEqual([absolute(BUILD)])
  })

  it('keeps no failed download', async () => {
    const entries = fakeCaches()
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))

    expect((await fetchSnapshot({ url: BUILD })).response.status).toBe(404)
    await settle()
    expect(entries.size).toBe(0)
  })

  it('reads the network alone where Cache Storage is missing', async () => {
    vi.stubGlobal('caches', undefined)
    Reflect.deleteProperty(globalThis, 'caches')
    vi.stubGlobal('fetch', async () => new Response('snapshot'))

    expect(await (await fetchSnapshot({ url: BUILD })).response.text()).toBe('snapshot')
  })
})
