/**
 * Backend that persists generated files. Kubb ships with `fsStorage` (writes
 * to disk) and `memoryStorage` (keeps everything in RAM). Implement this
 * interface to write somewhere else, such as S3 or a database.
 *
 * Method names follow Node's filesystem vocabulary, so `readItem` reads like
 * `readFile` and `writeItem` like `writeFile`.
 *
 * @deprecated Kubb v6 writes to disk itself. For another backend, generate with `output.write: false` and send each `file.text` where it has to go. Removed in Kubb v6.
 */
export type Storage = {
  /**
   * Identifier used in logs and diagnostics (`'fs'`, `'memory'`, `'s3'`).
   */
  readonly name: string
  /**
   * Reads the stored string. Returns `null` when the key is missing.
   */
  readItem(key: string): Promise<string | null>
  /**
   * Stores `value` under `key`, creating any required structure (directories,
   * buckets, ...).
   *
   * Pass `stored` when the caller already read the previous value to avoid
   * reading it again in storage implementations that support the optimization.
   */
  writeItem(key: string, value: string, options?: { stored?: string | null }): Promise<void>
  /**
   * Deletes the entry for `key`. No-op when the key does not exist.
   */
  removeItem(key: string): Promise<void>
  /**
   * Returns the stored keys. With `base`, a folder, returns the keys inside it as posix paths relative to it.
   */
  readKeys(base?: string): Promise<Array<string>>
  /**
   * Removes stored entries. Pass `base`, a folder, to remove only the keys inside it.
   *
   * Omitting `base` is implementation-defined: in-memory stores wipe every
   * entry, while filesystem-backed stores treat a missing `base` as a no-op so
   * a bare `empty()` can never delete outside a known output directory.
   */
  empty(base?: string): Promise<void>
}

/**
 * Defines a custom storage backend. The builder receives user options and
 * returns a `Storage` implementation. Kubb ships with filesystem and in-memory
 * storages. A custom backend writes generated files elsewhere, such as cloud
 * storage or a database.
 *
 * @example A minimal in-memory storage
 * ```ts
 * import { defineStorage } from '@kubb/core'
 *
 * export const memoryStorage = defineStorage(() => {
 *   const store = new Map<string, string>()
 *
 *   return {
 *     name: 'memory',
 *     async readItem(key) {
 *       return store.get(key) ?? null
 *     },
 *     async writeItem(key, value) {
 *       store.set(key, value)
 *     },
 *     async removeItem(key) {
 *       store.delete(key)
 *     },
 *     async readKeys(base) {
 *       const keys = [...store.keys()]
 *       if (!base) return keys
 *       const dir = `${base.replace(/\/+$/, '')}/`
 *       return keys.filter((k) => k.startsWith(dir)).map((k) => k.slice(dir.length))
 *     },
 *     async empty(base) {
 *       if (!base) store.clear()
 *     },
 *   }
 * })
 * ```
 *
 * @deprecated Kubb v6 writes to disk itself. For another backend, generate with `output.write: false` and send each `file.text` where it has to go. Removed in Kubb v6.
 */
export function defineStorage<TOptions = Record<string, never>>(build: (options: TOptions) => Storage): (options?: TOptions) => Storage {
  return (options) => build((options ?? {}) as TOptions)
}

/** @deprecated Use `defineStorage`. Removed in Kubb v6. */
export const createStorage: typeof defineStorage = defineStorage
