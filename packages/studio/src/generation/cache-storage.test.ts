import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cacheStorage, resolveCacheDir } from './cache-storage.ts'

const dirs: Array<string> = []

function makeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'kubb-cache-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('resolveCacheDir', () => {
  it('gives two roots sharing the temp directory their own cache', () => {
    expect(resolveCacheDir(makeDir())).not.toBe(resolveCacheDir(makeDir()))
  })
})

describe('cacheStorage', () => {
  it('reads, writes and empties plain keys inside the cache directory', async () => {
    const dir = makeDir()
    mkdirSync(join(dir, 'node_modules'))
    const storage = cacheStorage({ root: dir })

    expect(await storage.readItem('missing.json')).toBeUndefined()

    await storage.writeItem('studio/manifest.json', '{"a":1}')

    expect(readFileSync(join(dir, 'node_modules', '.cache', 'kubb', 'studio', 'manifest.json'), 'utf8')).toBe('{"a":1}')
    expect(await storage.readItem('studio/manifest.json')).toBe('{"a":1}')

    await storage.empty('studio/')

    expect(await storage.readItem('studio/manifest.json')).toBeUndefined()
  })
})
