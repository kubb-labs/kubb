import { openCache } from './snapshotCache.ts'

/** The Cache Storage cache that keeps the extensions a visitor added, so the next start restores them without npm. */
const CACHE_NAME = 'kubb-sandbox-extensions'

/** An extension the sandbox keeps on this device: its package name and version. */
export type SavedExtension = { name: string; version: string }

/** A kept extension with its archive. */
export type KeptExtension = SavedExtension & { archive: Uint8Array }

export type SaveExtensionOptions = {
  extension: SavedExtension
  /** The archive `packChanges` made of the files the add changed. */
  archive: Uint8Array<ArrayBuffer>
}

/**
 * The extensions kept on this device for one Kubb version, in the order they were added, by package name and version.
 * Each one is an archive of the files its `kubb add` changed on top of the ones before it, under
 * `<folder>/extensions/<position>-<name>@<version>.tar.gz`, and `<folder>/extensions/index.json` lists them in order.
 * The archives are layers, so none is dropped, not even when the same extension is added again. `folder` is the URL of
 * the Kubb version's build, so a new Kubb version starts empty and drops what the older ones kept. Make one with
 * {@link createExtensionsStore}.
 */
export class ExtensionsStore {
  readonly folder: string

  constructor(folder: string) {
    this.folder = folder
  }

  get #indexUrl(): string {
    return `${this.folder}/extensions/index.json`
  }

  #archiveUrl({ extension: { name, version }, position }: { extension: SavedExtension; position: number }): string {
    return `${this.folder}/extensions/${position}-${encodeURIComponent(name)}@${encodeURIComponent(version)}.tar.gz`
  }

  async #readIndex(cache: Cache): Promise<Array<SavedExtension>> {
    const response = await cache.match(this.#indexUrl)
    if (!response) return []

    try {
      const index: unknown = await response.json()

      return Array.isArray(index) ? index.filter(isSavedExtension) : []
    } catch {
      return []
    }
  }

  /**
   * The kept extensions with their archives, in the order they were added. A missing archive ends the list there,
   * since the layers after it build on it.
   */
  async list(): Promise<Array<KeptExtension>> {
    const cache = await openCache(CACHE_NAME)
    if (!cache) return []

    const saved: Array<KeptExtension> = []
    for (const [position, extension] of (await this.#readIndex(cache)).entries()) {
      const response = await cache.match(this.#archiveUrl({ extension, position }))
      if (!response) break
      saved.push({ ...extension, archive: new Uint8Array(await response.arrayBuffer()) })
    }

    return saved
  }

  /** Keeps an extension's archive as the next layer. */
  async save({ extension, archive }: SaveExtensionOptions): Promise<void> {
    const cache = await openCache(CACHE_NAME)
    if (!cache) return

    const index = await this.#readIndex(cache)
    const archiveUrl = this.#archiveUrl({ extension, position: index.length })
    await cache.put(archiveUrl, new Response(archive, { headers: { 'content-type': 'application/gzip' } }))
    await cache.put(this.#indexUrl, Response.json([...index, extension]))
    await dropOtherFolders({ cache, folder: this.folder })
  }

  /** Forgets every kept extension of this Kubb version. */
  async clear(): Promise<void> {
    const cache = await openCache(CACHE_NAME)
    if (!cache) return

    const keys = await cache.keys()
    await Promise.all(keys.filter(({ url }) => url.startsWith(`${this.folder}/`)).map((request) => cache.delete(request)))
  }
}

export function createExtensionsStore(folder: string): ExtensionsStore {
  return new ExtensionsStore(folder)
}

function isSavedExtension(value: unknown): value is SavedExtension {
  if (typeof value !== 'object' || value === null) return false

  const { name, version } = value as Record<string, unknown>

  return typeof name === 'string' && typeof version === 'string'
}

async function dropOtherFolders({ cache, folder }: { cache: Cache; folder: string }): Promise<void> {
  const keys = await cache.keys()
  await Promise.all(keys.filter(({ url }) => !url.startsWith(`${folder}/`)).map((request) => cache.delete(request)))
}
