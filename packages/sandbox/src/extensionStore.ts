import { openCache } from './snapshotCache.ts'

/** The Cache Storage cache that keeps the extensions a visitor added, so the next start restores them without npm. */
const CACHE_NAME = 'kubb-sandbox-extensions'

/** An extension the sandbox keeps on this device: its package name and version. */
export type SavedExtension = { name: string; version: string }

export type ExtensionStore = ReturnType<typeof createExtensionStore>

/**
 * The extensions kept on this device for one Kubb version, in the order they were added, by package name and version.
 * Each one is an archive of the files its `kubb add` changed on top of the ones before it, under
 * `<folder>/extensions/<position>-<name>@<version>.tar.gz`, and `<folder>/extensions/index.json` lists them in order.
 * The archives are layers, so none is dropped, not even when the same extension is added again. `folder` is the URL of
 * the Kubb version's build, so a new Kubb version starts empty and drops what the older ones kept.
 */
export function createExtensionStore(folder: string) {
  const indexUrl = `${folder}/extensions/index.json`
  const archiveUrl = ({ name, version }: SavedExtension, position: number) =>
    `${folder}/extensions/${position}-${encodeURIComponent(name)}@${encodeURIComponent(version)}.tar.gz`

  async function readIndex(cache: Cache): Promise<Array<SavedExtension>> {
    const response = await cache.match(indexUrl)
    if (!response) return []
    const index: unknown = await response.json().catch(() => [])
    return Array.isArray(index) ? index.filter(isSavedExtension) : []
  }

  return {
    /**
     * The kept extensions with their archives, in the order they were added. A missing archive ends the list there,
     * since the layers after it build on it.
     */
    async list(): Promise<Array<SavedExtension & { archive: Uint8Array }>> {
      const cache = await openCache(CACHE_NAME)
      if (!cache) return []
      const saved: Array<SavedExtension & { archive: Uint8Array }> = []
      for (const [position, extension] of (await readIndex(cache)).entries()) {
        const response = await cache.match(archiveUrl(extension, position))
        if (!response) break
        saved.push({ ...extension, archive: new Uint8Array(await response.arrayBuffer()) })
      }
      return saved
    },
    /** Keeps an extension's archive as the next layer. */
    async save(extension: SavedExtension, archive: Uint8Array<ArrayBuffer>): Promise<void> {
      const cache = await openCache(CACHE_NAME)
      if (!cache) return
      const index = await readIndex(cache)
      await cache.put(archiveUrl(extension, index.length), new Response(archive, { headers: { 'content-type': 'application/gzip' } }))
      await cache.put(indexUrl, Response.json([...index, extension]))
      await dropOtherFolders(cache, folder)
    },
    /** Forgets every kept extension of this Kubb version. */
    async clear(): Promise<void> {
      const cache = await openCache(CACHE_NAME)
      if (!cache) return
      const keys = await cache.keys()
      await Promise.all(keys.filter(({ url }) => url.startsWith(`${folder}/`)).map((request) => cache.delete(request)))
    },
  }
}

function isSavedExtension(value: unknown): value is SavedExtension {
  if (typeof value !== 'object' || value === null) return false
  const { name, version } = value as Record<string, unknown>
  return typeof name === 'string' && typeof version === 'string'
}

async function dropOtherFolders(cache: Cache, folder: string): Promise<void> {
  const keys = await cache.keys()
  await Promise.all(keys.filter(({ url }) => !url.startsWith(`${folder}/`)).map((request) => cache.delete(request)))
}
