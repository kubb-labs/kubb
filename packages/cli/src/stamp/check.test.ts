import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { digestAllEnv, digestEnv, readFreshStamp, skipUpToDate, type Stamp, stampPath, statEntry } from './check.ts'

describe('stamp check', () => {
  let cwd: string
  const argv = ['generate']

  beforeEach(async () => {
    cwd = await mkdtemp(join(tmpdir(), 'kubb-stamp-'))
    await mkdir(join(cwd, 'node_modules'))
  })

  afterEach(async () => {
    await rm(cwd, { recursive: true, force: true })
  })

  async function writeStampFile(stamp: Partial<Stamp>): Promise<void> {
    const file = stampPath({ cwd, argv })!
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, JSON.stringify({ env: [], allEnv: null, files: [], absent: [], message: 'up to date', ...stamp }))
  }

  it('keeps the stamp in the nearest node_modules folder and gives none without one', async () => {
    const nested = join(cwd, 'packages', 'app')
    await mkdir(nested, { recursive: true })

    expect(stampPath({ cwd: nested, argv })?.startsWith(join(cwd, 'node_modules', '.cache', 'kubb'))).toBe(true)
    expect(stampPath({ cwd, argv })).not.toBe(stampPath({ cwd, argv: ['generate', '--config', 'other.ts'] }))
  })

  it('finds no stamp before one is written', () => {
    expect(readFreshStamp({ cwd, argv, env: {} })).toBeUndefined()
  })

  it('matches while every recorded file keeps its size and modification time', async () => {
    const file = join(cwd, 'petStore.yaml')
    await writeFile(file, 'openapi: 3.0.0\n')
    await writeStampFile({ files: [statEntry(file)!] })

    expect(readFreshStamp({ cwd, argv, env: {} })?.message).toBe('up to date')

    await utimes(file, new Date(), new Date(Date.now() + 5000))

    expect(readFreshStamp({ cwd, argv, env: {} })).toBeUndefined()
  })

  it('stops matching when a recorded file changes size or is deleted', async () => {
    const file = join(cwd, 'pet.ts')
    await writeFile(file, 'export type Pet = {}\n')
    const [path, size, mtimeMs] = statEntry(file)!
    await writeStampFile({ files: [[path, size + 1, mtimeMs]] })

    expect(readFreshStamp({ cwd, argv, env: {} })).toBeUndefined()

    await writeStampFile({ files: [[path, size, mtimeMs]] })
    await rm(file)

    expect(readFreshStamp({ cwd, argv, env: {} })).toBeUndefined()
  })

  it('stops matching when a file that was absent appears', async () => {
    const earlier = join(cwd, '.kubbrc.ts')
    await writeStampFile({ absent: [earlier] })

    expect(readFreshStamp({ cwd, argv, env: {} })).toBeDefined()

    await writeFile(earlier, 'export default {}\n')

    expect(readFreshStamp({ cwd, argv, env: {} })).toBeUndefined()
  })

  it('stops matching when an environment variable the config read changes', async () => {
    await writeStampFile({
      env: [
        ['API_URL', digestEnv({ name: 'API_URL', value: 'https://a.test' })],
        ['UNSET', null],
      ],
    })

    expect(readFreshStamp({ cwd, argv, env: { API_URL: 'https://a.test', OTHER: '1' } })).toBeDefined()
    expect(readFreshStamp({ cwd, argv, env: { API_URL: 'https://b.test' } })).toBeUndefined()
    expect(readFreshStamp({ cwd, argv, env: { API_URL: 'https://a.test', UNSET: '' } })).toBeUndefined()
  })

  it('compares the whole environment when the config listed it', async () => {
    await writeStampFile({ allEnv: digestAllEnv({ A: '1' }) })

    expect(readFreshStamp({ cwd, argv, env: { A: '1' } })).toBeDefined()
    expect(readFreshStamp({ cwd, argv, env: { A: '1', B: '2' } })).toBeUndefined()
  })

  it('never stores an environment value', () => {
    expect(digestEnv({ name: 'TOKEN', value: 'secret-value' })).not.toContain('secret')
    expect(digestEnv({ name: 'TOKEN', value: undefined })).toBeNull()
  })

  it('treats a stamp it cannot read as no stamp', async () => {
    const file = stampPath({ cwd, argv })!
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, '{"files": 1}')

    expect(readFreshStamp({ cwd, argv, env: {} })).toBeUndefined()

    await writeFile(file, 'not json')

    expect(readFreshStamp({ cwd, argv, env: {} })).toBeUndefined()
  })

  it('prints the recorded line and reports the skip', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})

    expect(skipUpToDate({ cwd, argv })).toBe(false)

    await writeStampFile({ message: 'up to date' })

    expect(skipUpToDate({ cwd, argv })).toBe(true)
    expect(log).toHaveBeenCalledExactlyOnceWith('up to date')
  })

  it('prints nothing for a silent run', async () => {
    using log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await writeStampFile({ message: null })

    expect(skipUpToDate({ cwd, argv })).toBe(true)
    expect(log).not.toHaveBeenCalled()
  })
})
