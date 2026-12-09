/** The Cache Storage cache that keeps the sandbox snapshot on this device between visits. */
const CACHE_NAME = 'kubb-sandbox'

/**
 * The snapshot at `url`, from this device's Cache Storage when an earlier visit kept it, else from the network, keeping
 * a copy and dropping those of other builds. A build's folder never changes, so a kept copy stays valid. Without Cache
 * Storage, or when it fails or is full, the network answers alone. `kept` says whether the copy on this device answered.
 */
export async function fetchSnapshot(url: string, signal?: AbortSignal): Promise<{ response: Response; kept: boolean }> {
  const cache = await openCache(CACHE_NAME)
  const kept = await cache?.match(url).catch(() => undefined)
  if (kept) return { response: kept, kept: true }

  const response = await fetch(url, { signal })
  if (!cache || !response.ok) return { response, kept: false }
  void cache
    .put(url, response.clone())
    .then(() => dropOtherBuilds(cache, url))
    .catch(() => undefined)

  return { response, kept: false }
}

/** The Cache Storage cache `name`, or undefined where there is none, such as outside a secure context. */
export async function openCache(name: string): Promise<Cache | undefined> {
  if (!('caches' in globalThis)) return undefined
  return caches.open(name).catch(() => undefined)
}

async function dropOtherBuilds(cache: Cache, url: string): Promise<void> {
  const keys = await cache.keys()
  await Promise.all(keys.filter((request) => request.url !== new URL(url, location.href).href).map((request) => cache.delete(request)))
}
