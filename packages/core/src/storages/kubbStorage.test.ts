import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { kubbStorage, resolveKubbDir } from './kubbStorage.ts'

let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'kubb-home-'))
  vi.stubEnv('KUBB_HOME', home)
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

describe('resolveKubbDir', () => {
  it.skipIf(process.platform === 'win32')('creates the folder with mode 0700 and tightens an existing one', () => {
    chmodSync(home, 0o755)

    expect(statSync(resolveKubbDir('cache')).mode & 0o777).toBe(0o700)
    expect(statSync(resolveKubbDir()).mode & 0o777).toBe(0o700)
  })

  it('falls back to a per-user folder in the OS temp directory when the base cannot be created', () => {
    const file = join(home, 'file')
    writeFileSync(file, '')

    const dir = resolveKubbDir(join(file, 'cache'))

    expect(dir.startsWith(join(tmpdir(), `kubb-${process.getuid?.() ?? userInfo().username}`, ''))).toBe(true)
    expect(statSync(dir).isDirectory()).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it('names the fallback folder by the user name where there is no uid', () => {
    const file = join(home, 'file')
    writeFileSync(file, '')
    const getuid = Object.getOwnPropertyDescriptor(process, 'getuid')
    Object.defineProperty(process, 'getuid', { value: undefined, configurable: true })

    try {
      const dir = resolveKubbDir(join(file, 'cache'))

      expect(dir.startsWith(join(tmpdir(), `kubb-${userInfo().username}`, ''))).toBe(true)
      rmSync(dir, { recursive: true, force: true })
    } finally {
      if (getuid) Object.defineProperty(process, 'getuid', getuid)
      else Reflect.deleteProperty(process, 'getuid')
    }
  })
})

describe('kubbStorage', () => {
  it('reads and writes files in the format unstorage used', async () => {
    const storage = kubbStorage({ base: 'project' })
    writeFileSync(join(home, 'project', 'credentials.json'), '{"studioUrl":"https://studio.kubb.dev","token":"t"}')
    writeFileSync(join(home, 'project', 'machine-secret'), 'abc123')

    expect(await storage.getItem('credentials.json')).toEqual({ studioUrl: 'https://studio.kubb.dev', token: 't' })
    expect(await storage.getItem('machine-secret')).toBe('abc123')

    await storage.setItem('credentials.json', { studioUrl: 'https://studio.kubb.dev', token: 't' })
    expect(readFileSync(join(home, 'project', 'credentials.json'), 'utf8')).toBe('{"studioUrl":"https://studio.kubb.dev","token":"t"}')
  })

  it('returns null for a missing key and removes keys', async () => {
    const storage = kubbStorage({ base: 'cache' })

    expect(await storage.getItem('missing')).toBeNull()
    await storage.setItem('machine-secret', 'secret')
    await storage.removeItem('machine-secret')
    await storage.removeItem('machine-secret')

    expect(await storage.getItem('machine-secret')).toBeNull()
  })

  it('maps `:` to folders and rejects keys outside the folder', async () => {
    const storage = kubbStorage({ base: 'cache' })

    await storage.setItem('reports:a.js', 'a')
    expect(readFileSync(join(home, 'cache', 'reports', 'a.js'), 'utf8')).toBe('a')
    await expect(storage.setItem('../escape', 'x')).rejects.toThrow('Invalid key')
    await expect(storage.getItem('reports/../../escape')).rejects.toThrow('Invalid key')
  })
})
