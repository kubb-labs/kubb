---
layout: doc
title: Storage - Where Kubb writes generated files
description: Storage backends decide where Kubb writes generated files. Covers defineStorage, the Storage interface, and the fsStorage and memoryStorage backends.
outline:
  - 2
  - 3
order: 7
navigation:
  title: Storage
  icon: i-iconoir-database
---

# Storage

A storage backend decides where Kubb writes generated files. Set it with the config's [`storage`](/docs/5.x/reference/configuration#storage) field.

> [!WARNING]
> Storage is deprecated, and removed in Kubb v6. Use [`output.write: false`](/docs/5.x/reference/configuration#outputwrite) to keep the output in memory. See [Deprecations](/docs/5.x/reference/deprecations#ready-for-v6).

## Built-in backends

| Backend from `kubb/kit` | `name`     | Writes                                                                 |
| ----------------------- | ---------- | ---------------------------------------------------------------------- |
| `fsStorage()`           | `'fs'`     | The default. To disk, creating folders and skipping unchanged content. |
| `memoryStorage()`       | `'memory'` | A `Map`, for tests, CI checks, and dry runs.                           |

> [!WARNING]
> `output.format`, `output.lint`, and `output.postGenerate` run only for a backend named `'fs'`. Other backends, such as S3, skip them and report [`KUBB_OUTPUT_PASSES_SKIPPED`](/docs/5.x/reference/diagnostics#kubb-output-passes-skipped).

## `defineStorage`

```typescript [Signature]
const defineStorage: <TOptions = Record<string, never>>(build: (options: TOptions) => Storage) => (options?: TOptions) => Storage
```

```typescript [memory-storage.ts]
import { defineStorage } from 'kubb/kit'

export const memoryStorage = defineStorage(() => {
  const store = new Map<string, string>()
  return {
    name: 'memory',
    readItem: async (key) => store.get(key) ?? null,
    writeItem: async (key, value) => void store.set(key, value),
    removeItem: async (key) => void store.delete(key),
    async readKeys(base) {
      const keys = [...store.keys()]
      if (!base) return keys
      const dir = `${base.replace(/\/+$/, '')}/`
      return keys.filter((k) => k.startsWith(dir)).map((k) => k.slice(dir.length))
    },
    async empty(base) {
      const dir = base && `${base.replace(/\/+$/, '')}/`
      for (const k of store.keys()) if (!dir || k.startsWith(dir)) store.delete(k)
    },
  }
})
```

## `Storage` interface {#storage-interface}

Every member is required. Keys are absolute file paths. Kubb skips `writeItem` for unchanged content.

| Member         | Signature                                                                              | Does                                                                 |
| -------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `name`         | `string`                                                                               | Name in logs and diagnostics.                                        |
| `readItem()`   | `(key: string) => Promise<string \| null>`                                             | The content, or `null` if missing.                                   |
| `writeItem()`  | `(key: string, value: string, options?: { stored?: string \| null }) => Promise<void>` | `stored` is the previous content, if Kubb read it.                   |
| `removeItem()` | `(key: string) => Promise<void>`                                                       | Deletes an item, if present.                                         |
| `readKeys()`   | `(base?: string) => Promise<string[]>`                                                 | Lists keys, or those inside folder `base`.                           |
| `empty()`      | `(base?: string) => Promise<void>`                                                     | Deletes items inside folder `base`. Without it, the backend decides. |

### Storage keys {#storage-keys}

With `base`, `readKeys` returns the keys inside it as relative posix paths, such as `models/pet.ts`, and `empty` removes them. A sibling folder such as `${base}2/` is not inside. Custom backends must match. Without `base`:

| Backend           | `readKeys()` returns                    | `empty()`           |
| ----------------- | --------------------------------------- | ------------------- |
| `fsStorage()`     | Paths relative to the working directory | Does nothing        |
| `memoryStorage()` | The stored absolute keys                | Deletes every entry |
