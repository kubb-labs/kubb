import { hash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { emptyDir, readIfExists, writeRaw } from '@internals/utils'

/**
 * Where Studio keeps recent generations: files under plain keys inside one folder.
 */
export type CacheStorage = {
  /** The stored value, or `undefined` when the key holds none. */
  readItem(key: string): Promise<string | undefined>
  writeItem(key: string, value: string): Promise<void>
  /**
   * Deletes the folder `base` and everything in it.
   */
  empty(base: string): Promise<void>
}

/**
 * Directory Studio keeps its cache in. A project with a `node_modules` gets
 * `node_modules/.cache/kubb`, the convention babel and eslint already use, so the cache stays out
 * of version control. Without one it falls back to the OS temp directory, keyed by root so two
 * projects sharing that directory keep their own cache.
 *
 * @example Inside a project
 * `resolveCacheDir('/project') // '/project/node_modules/.cache/kubb'`
 */
export function resolveCacheDir(root: string): string {
  const nodeModules = join(root, 'node_modules')
  if (existsSync(nodeModules)) return join(nodeModules, '.cache', 'kubb')

  return join(tmpdir(), 'kubb', hash('sha256', root).slice(0, 16))
}

/**
 * The cache of the project at `root`. Keys are plain names resolved inside {@link resolveCacheDir},
 * so a caller stores `'x.json'` without knowing where the cache lives.
 *
 * @example
 * ```ts
 * const cache = cacheStorage({ root: config.root })
 * await cache.writeItem('entries.json', JSON.stringify(entries))
 * ```
 */
export function cacheStorage({ root }: { root: string }): CacheStorage {
  const dir = resolveCacheDir(root)

  return {
    readItem: (key) => readIfExists(join(dir, key)),
    writeItem: (key, value) => writeRaw(join(dir, key), value),
    empty: (base) => emptyDir(join(dir, base)),
  }
}
