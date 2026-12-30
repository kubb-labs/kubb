import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveKubbDir } from './kubb-dir.ts'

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

  it('falls back to the OS temp directory when the base cannot be created', () => {
    const file = join(home, 'file')
    writeFileSync(file, '')

    const dir = resolveKubbDir(join(file, 'cache'))

    expect(dir.startsWith(join(tmpdir(), 'kubb'))).toBe(true)
    expect(statSync(dir).isDirectory()).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })
})
