import { toPosixPath } from '@internals/utils'
import { defineStorage } from '../storage.ts'

// `key` relative to the folder `base`, or `undefined` outside it, so `/p/gen2/a.ts` is not inside `/p/gen`.
function relativeTo({ key, base }: { key: string; base: string }): string | undefined {
  const path = toPosixPath(key)
  const folder = toPosixPath(base).replace(/\/+$/, '')
  if (path === folder) return ''
  return path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : undefined
}

/**
 * In-memory storage driver. Useful for testing and dry-run scenarios where
 * generated output should be captured without touching the filesystem.
 *
 * All data lives in a `Map` scoped to the storage instance and is discarded
 * when the instance is garbage-collected.
 *
 * @example
 * ```ts
 * import { memoryStorage } from '@kubb/core'
 * import { defineConfig } from 'kubb'
 *
 * export default defineConfig({
 *   input:  './petStore.yaml',
 *   output: { path: './src/gen' },
 *   storage: memoryStorage(),
 * })
 * ```
 *
 * @deprecated Set `output.write: false` and read `text` from each file of the result. Removed in Kubb v6.
 */
export const memoryStorage = defineStorage(() => {
  const store = new Map<string, string>()

  return {
    name: 'memory',
    async readItem(key: string) {
      return store.get(key) ?? null
    },
    async writeItem(key: string, value: string) {
      store.set(key, value)
    },
    async removeItem(key: string) {
      store.delete(key)
    },
    async readKeys(base?: string) {
      const keys = [...store.keys()]
      if (!base) return keys
      return keys.map((key) => relativeTo({ key, base })).filter((name): name is string => !!name)
    },
    async empty(base?: string) {
      for (const key of store.keys()) {
        if (!base || relativeTo({ key, base }) !== undefined) store.delete(key)
      }
    },
  }
})
