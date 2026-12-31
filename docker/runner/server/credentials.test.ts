import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let home: string

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'kubb-runner-home-'))
  vi.stubEnv('HOME', home)
  vi.stubEnv('KUBB_RUNNER_SECRET', '')
  vi.resetModules()
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(home, { recursive: true, force: true })
})

describe('runner storage', () => {
  it('keeps credentials in an owner-only folder, and only for the Studio that issued them', async () => {
    const { createCredentialStore } = await import('./credentials.ts')
    const store = createCredentialStore()

    await store.write({ studioUrl: 'https://studio.test', token: 'token' })

    await expect(store.read('https://studio.test')).resolves.toStrictEqual({ studioUrl: 'https://studio.test', token: 'token' })
    await expect(store.read('https://elsewhere.test')).resolves.toBeNull()
    expect((await stat(path.join(home, '.kubb', 'cache'))).mode & 0o777).toBe(0o700)

    await store.write({ studioUrl: 'https://studio.test', token: '' })
    await expect(store.read('https://studio.test')).resolves.toBeNull()

    await store.clear()
    await expect(store.read('https://studio.test')).resolves.toBeNull()
  })

  it('reads the files an earlier runner left on the volume', async () => {
    const cache = path.join(home, '.kubb', 'cache')
    await mkdir(cache, { recursive: true })
    await writeFile(path.join(cache, 'studio-credentials'), '{"studioUrl":"https://studio.test","token":"token"}')
    await writeFile(path.join(cache, 'machine-secret'), 'abc123')
    const { createCredentialStore } = await import('./credentials.ts')
    const store = createCredentialStore()

    await expect(store.read('https://studio.test')).resolves.toStrictEqual({ studioUrl: 'https://studio.test', token: 'token' })
    await expect(store.getMachineId()).resolves.toBe('abc123')
  })

  it('keeps credentials in a temp folder when the volume is not writable', async () => {
    await writeFile(path.join(home, '.kubb'), '')
    vi.stubEnv('TMPDIR', home)
    const { createCredentialStore } = await import('./credentials.ts')
    const store = createCredentialStore()

    await store.write({ studioUrl: 'https://studio.test', token: 'token' })

    await expect(readFile(path.join(home, 'kubb-runner', 'studio-credentials'), 'utf8')).resolves.toBe('{"studioUrl":"https://studio.test","token":"token"}')
  })

  it('uses KUBB_RUNNER_SECRET as the machine id, or keeps a generated one on the volume', async () => {
    const { createCredentialStore } = await import('./credentials.ts')
    const store = createCredentialStore()

    const generated = await store.getMachineId()
    await expect(store.getMachineId()).resolves.toBe(generated)

    vi.stubEnv('KUBB_RUNNER_SECRET', 'fixed')
    await expect(store.getMachineId()).resolves.toBe('fixed')
  })
})
