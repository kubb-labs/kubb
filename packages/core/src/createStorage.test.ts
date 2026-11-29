import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createStorage, type Storage } from './createStorage.ts'
import { fsStorage } from './storages/fsStorage.ts'
import { memoryStorage } from './storages/memoryStorage.ts'

function createMapStorage(map: Map<string, string>) {
  return {
    name: 'memory',
    async readItem(key: string) {
      return map.get(key) ?? null
    },
    async writeItem(key: string, value: string) {
      map.set(key, value)
    },
    async removeItem(key: string) {
      map.delete(key)
    },
    async readKeys() {
      return [...map.keys()]
    },
    async empty() {
      map.clear()
    },
  }
}

describe('createStorage', () => {
  it('returns a callable that invokes the builder with provided options', () => {
    const factory = createStorage((options: { prefix: string }) => ({
      ...createMapStorage(new Map()),
      name: `custom-${options.prefix}`,
    }))

    const storage = factory({ prefix: 'test' })

    expect(storage.name).toBe('custom-test')
  })
})

type StorageCase = {
  name: string
  create(): Storage
  /** What `readItem` returns after `writeItem(key, value)`; the filesystem driver appends a newline. */
  written(value: string): string
}

const storages: Array<StorageCase> = [
  {
    name: 'memoryStorage',
    create: memoryStorage,
    written: (value) => value,
  },
  {
    name: 'fsStorage',
    create: fsStorage,
    written: (value) => `${value}\n`,
  },
]

// Every key lives under a temp dir that is removed afterwards, so the filesystem driver never touches the package.
describe.each(storages)('Storage contract: $name', ({ create, written }) => {
  let dir: string
  let storage: Storage

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'kubb-storage-'))
    storage = create()
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('returns the written value from readItem after writeItem', async () => {
    const key = join(dir, 'hello.ts')

    await storage.writeItem(key, 'export const x = 1')

    expect(await storage.readItem(key)).toBe(written('export const x = 1'))
  })

  it('removes an existing key with removeItem', async () => {
    const key = join(dir, 'remove.ts')

    await storage.writeItem(key, 'const b = 2')
    await storage.removeItem(key)

    expect(await storage.readItem(key)).toBeNull()
  })

  it('returns every key under a base from readKeys, as posix paths relative to the base', async () => {
    await storage.writeItem(join(dir, 'a.ts'), 'const a = 1')
    await storage.writeItem(join(dir, 'b.ts'), 'const b = 2')
    await storage.writeItem(join(dir, 'sub', 'c.ts'), 'const c = 3')

    expect((await storage.readKeys(dir)).toSorted()).toStrictEqual(['a.ts', 'b.ts', 'sub/c.ts'])
  })

  it('leaves out keys of a sibling folder that shares the base as a prefix', async () => {
    await storage.writeItem(join(dir, 'gen', 'x.ts'), 'const x = 1')
    await storage.writeItem(join(dir, 'gen2', 'y.ts'), 'const y = 2')
    await storage.writeItem(join(dir, 'generated', 'z.ts'), 'const z = 3')

    expect(await storage.readKeys(join(dir, 'gen'))).toStrictEqual(['x.ts'])

    await storage.empty(join(dir, 'gen'))

    expect(await storage.readItem(join(dir, 'gen', 'x.ts'))).toBeNull()
    expect(await storage.readItem(join(dir, 'gen2', 'y.ts'))).toBe(written('const y = 2'))
    expect(await storage.readItem(join(dir, 'generated', 'z.ts'))).toBe(written('const z = 3'))
  })

  it('reads and empties a base with a trailing separator like one without', async () => {
    await storage.writeItem(join(dir, 'gen', 'x.ts'), 'const x = 1')
    await storage.writeItem(join(dir, 'gen2', 'y.ts'), 'const y = 2')

    expect(await storage.readKeys(`${join(dir, 'gen')}/`)).toStrictEqual(['x.ts'])

    await storage.empty(`${join(dir, 'gen')}/`)

    expect(await storage.readItem(join(dir, 'gen', 'x.ts'))).toBeNull()
    expect(await storage.readItem(join(dir, 'gen2', 'y.ts'))).toBe(written('const y = 2'))
  })

  it('returns an empty array from readKeys for a missing base', async () => {
    expect(await storage.readKeys(join(dir, 'missing'))).toStrictEqual([])
  })

  it('removes only the keys under a base with empty', async () => {
    const other = join(dir, 'other', 'c.ts')
    await storage.writeItem(join(dir, 'gen', 'x.ts'), 'const x = 1')
    await storage.writeItem(join(dir, 'gen', 'y.ts'), 'const y = 2')
    await storage.writeItem(other, 'const c = 3')

    await storage.empty(join(dir, 'gen'))

    expect(await storage.readKeys(join(dir, 'gen'))).toStrictEqual([])
    expect(await storage.readItem(other)).toBe(written('const c = 3'))
  })
})
