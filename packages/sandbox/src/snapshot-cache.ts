/** The Cache Storage cache that keeps the sandbox snapshot on this device between visits. */
const CACHE_NAME = 'kubb-sandbox'

export type FetchSnapshotOptions = {
  url: string
  signal?: AbortSignal | undefined
}

export type FetchedSnapshot = {
  response: Response
  /** Whether the copy on this device answered. */
  kept: boolean
}

/**
 * The snapshot at `url`, from this device's Cache Storage when an earlier visit kept it, else from the network, keeping
 * a copy and dropping those of other builds. A build's folder never changes, so a kept copy stays valid. Without Cache
 * Storage, or when it fails or is full, the network answers alone.
 */
export async function fetchSnapshot({ url, signal }: FetchSnapshotOptions): Promise<FetchedSnapshot> {
  const cache = await openCache(CACHE_NAME)
  const kept = await matchKept({ cache, url })
  if (kept) return { response: kept, kept: true }

  const response = await fetch(url, { signal: signal ?? null })
  if (!cache || !response.ok) return { response, kept: false }

  // Not awaited: the start reads the response while the copy is written.
  void keepCopy({ cache, url, response: response.clone() })

  return { response, kept: false }
}

/** The Cache Storage cache `name`, or undefined where there is none, such as outside a secure context. */
export async function openCache(name: string): Promise<Cache | undefined> {
  if (!('caches' in globalThis)) return undefined

  try {
    return await caches.open(name)
  } catch {
    return undefined
  }
}

async function matchKept({ cache, url }: { cache: Cache | undefined; url: string }): Promise<Response | undefined> {
  try {
    return await cache?.match(url)
  } catch {
    return undefined
  }
}

/** Keeps the snapshot and drops those of other builds. A full or failing cache keeps nothing. */
async function keepCopy({ cache, url, response }: { cache: Cache; url: string; response: Response }): Promise<void> {
  try {
    await cache.put(url, response)
    const keys = await cache.keys()
    const kept = new URL(url, location.href).href
    await Promise.all(keys.filter((request) => request.url !== kept).map((request) => cache.delete(request)))
  } catch {
    // Without a copy the next start downloads again.
  }
}
