import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createExtensionsStore } from './ExtensionsStore.ts'

const FOLDER = 'https://studio.test/sandbox/5.39.0'
function bytes(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text)
}

/** Cache Storage as the browser keeps it: one cache of responses by URL. */
function fakeCaches() {
  const entries = new Map<string, Response>()
  const cache = {
    match: async (url: string) => entries.get(url)?.clone(),
    put: async (url: string, response: Response) => void entries.set(url, new Response(await response.arrayBuffer(), response)),
    keys: async () => [...entries.keys()].map((url) => new Request(url)),
    delete: async (request: Request | string) => entries.delete(typeof request === 'string' ? request : request.url),
  }
  vi.stubGlobal('caches', { open: async () => cache })

  return entries
}

describe('ExtensionsStore', () => {
  beforeEach(() => fakeCaches())
  afterEach(() => vi.unstubAllGlobals())

  it('keeps each extension by package name and version, in the order they were added', async () => {
    const store = createExtensionsStore(FOLDER)
    await store.save({ extension: { name: '@kubb/plugin-ts', version: '6.0.4' }, archive: bytes('ts') })
    await store.save({ extension: { name: '@kubb/plugin-zod', version: '6.1.0' }, archive: bytes('zod') })

    const saved = await store.list()

    expect(saved.map(({ name, version }) => `${name}@${version}`)).toStrictEqual(['@kubb/plugin-ts@6.0.4', '@kubb/plugin-zod@6.1.0'])
    expect(new TextDecoder().decode(saved[1]!.archive)).toBe('zod')
  })

  it('stores each archive under the Kubb version, its position, and the extension name and version', async () => {
    const entries = fakeCaches()
    await createExtensionsStore(FOLDER).save({ extension: { name: '@kubb/plugin-ts', version: '6.0.4' }, archive: bytes('ts') })

    expect([...entries.keys()]).toStrictEqual([`${FOLDER}/extensions/0-%40kubb%2Fplugin-ts@6.0.4.tar.gz`, `${FOLDER}/extensions/index.json`])
  })

  it('keeps every layer when an extension is added again, since later archives build on earlier ones', async () => {
    const store = createExtensionsStore(FOLDER)
    await store.save({ extension: { name: '@kubb/plugin-ts', version: '6.0.3' }, archive: bytes('old') })
    await store.save({ extension: { name: '@kubb/plugin-zod', version: '6.1.0' }, archive: bytes('zod') })
    await store.save({ extension: { name: '@kubb/plugin-ts', version: '6.0.4' }, archive: bytes('new') })

    const saved = await store.list()

    expect(saved.map(({ name, version }) => `${name}@${version}`)).toStrictEqual(['@kubb/plugin-ts@6.0.3', '@kubb/plugin-zod@6.1.0', '@kubb/plugin-ts@6.0.4'])
  })

  it('stops the list at a missing archive, since the layers after it build on it', async () => {
    const entries = fakeCaches()
    const store = createExtensionsStore(FOLDER)
    await store.save({ extension: { name: '@kubb/plugin-ts', version: '6.0.4' }, archive: bytes('ts') })
    await store.save({ extension: { name: '@kubb/plugin-zod', version: '6.1.0' }, archive: bytes('zod') })
    entries.delete(`${FOLDER}/extensions/0-%40kubb%2Fplugin-ts@6.0.4.tar.gz`)

    expect(await store.list()).toStrictEqual([])
  })

  it('drops what other Kubb versions kept', async () => {
    const entries = fakeCaches()
    await createExtensionsStore('https://studio.test/sandbox/5.38.0').save({ extension: { name: '@kubb/plugin-ts', version: '6.0.4' }, archive: bytes('ts') })
    await createExtensionsStore(FOLDER).save({ extension: { name: '@kubb/plugin-ts', version: '6.0.4' }, archive: bytes('ts') })

    expect([...entries.keys()].every((url) => url.startsWith(`${FOLDER}/`))).toBe(true)
    expect(await createExtensionsStore('https://studio.test/sandbox/5.38.0').list()).toStrictEqual([])
  })

  it('forgets every kept extension of its Kubb version', async () => {
    const store = createExtensionsStore(FOLDER)
    await store.save({ extension: { name: '@kubb/plugin-ts', version: '6.0.4' }, archive: bytes('ts') })

    await store.clear()

    expect(await store.list()).toStrictEqual([])
  })

  it('keeps nothing without Cache Storage', async () => {
    vi.unstubAllGlobals()
    const store = createExtensionsStore(FOLDER)

    await store.save({ extension: { name: '@kubb/plugin-ts', version: '6.0.4' }, archive: bytes('ts') })

    expect(await store.list()).toStrictEqual([])
  })
})
