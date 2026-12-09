/** The Cache Storage cache that keeps the extensions a visitor added, so the next start restores them without npm. */
const CACHE_NAME = 'kubb-sandbox-extensions'

/** An extension the sandbox keeps on this device: its package name and version. */
export type SavedExtension = { name: string; version: string }

/**
 * The extensions kept on this device for one Kubb version, in the order they were added, by package name and version.
 * Each one is an archive of the files its `kubb add` changed, under `<folder>/extensions/<name>@<version>.tar.gz`, and
 * `<folder>/extensions/index.json` lists them in order. `folder` is the URL of the Kubb version's build, so a new Kubb
 * version starts empty and drops what the older ones kept.
 */
export function createExtensionStore(folder: string) {
  const indexUrl = `${folder}/extensions/index.json`
  const archiveUrl = ({ name, version }: SavedExtension) => `${folder}/extensions/${encodeURIComponent(name)}@${encodeURIComponent(version)}.tar.gz`

  async function readIndex(cache: Cache): Promise<Array<SavedExtension>> {
    const response = await cache.match(indexUrl)
    if (!response) return []
    const index: unknown = await response.json().catch(() => [])
    return Array.isArray(index) ? index.filter(isSavedExtension) : []
  }

  return {
    /** The kept extensions with their archives, in the order they were added. One without its archive is skipped. */
    async list(): Promise<Array<SavedExtension & { archive: Uint8Array }>> {
      const cache = await openCache()
      if (!cache) return []
      const saved = await Promise.all(
        (await readIndex(cache)).map(async (extension) => {
          const response = await cache.match(archiveUrl(extension))
          return response ? { ...extension, archive: new Uint8Array(await response.arrayBuffer()) } : undefined
        }),
      )
      return saved.filter((extension) => extension !== undefined)
    },
    /** Keeps an extension's archive. One with the same name, such as an older version, gives up its place and archive. */
    async save(extension: SavedExtension, archive: Uint8Array<ArrayBuffer>): Promise<void> {
      const cache = await openCache()
      if (!cache) return
      const index = await readIndex(cache)
      const replaced = index.filter(({ name }) => name === extension.name)
      await cache.put(archiveUrl(extension), new Response(archive, { headers: { 'content-type': 'application/gzip' } }))
      await Promise.all(replaced.filter(({ version }) => version !== extension.version).map((old) => cache.delete(archiveUrl(old))))
      const next = [...index.filter(({ name }) => name !== extension.name), extension]
      await cache.put(indexUrl, Response.json(next))
      await dropOtherFolders(cache, folder)
    },
    /** Forgets every kept extension of this Kubb version. */
    async clear(): Promise<void> {
      const cache = await openCache()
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

async function openCache(): Promise<Cache | undefined> {
  // Cache Storage exists only in a secure context. Without it, nothing is kept and each start installs again.
  if (!('caches' in globalThis)) return undefined
  return caches.open(CACHE_NAME).catch(() => undefined)
}

async function dropOtherFolders(cache: Cache, folder: string): Promise<void> {
  const keys = await cache.keys()
  await Promise.all(keys.filter(({ url }) => !url.startsWith(`${folder}/`)).map((request) => cache.delete(request)))
}
