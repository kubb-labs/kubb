import { mkdtemp, rm, stat } from 'node:fs/promises'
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
    const { clearCredentials, readCredentials, writeCredentials } = await import('./storage.ts')

    await writeCredentials({ studioUrl: 'https://studio.test', token: 'token' })

    await expect(readCredentials('https://studio.test')).resolves.toStrictEqual({ studioUrl: 'https://studio.test', token: 'token' })
    await expect(readCredentials('https://elsewhere.test')).resolves.toBeNull()
    expect((await stat(path.join(home, '.kubb', 'cache'))).mode & 0o777).toBe(0o700)

    await writeCredentials({ studioUrl: 'https://studio.test', token: '' })
    await expect(readCredentials('https://studio.test')).resolves.toBeNull()

    await clearCredentials()
    await expect(readCredentials('https://studio.test')).resolves.toBeNull()
  })

  it('uses KUBB_RUNNER_SECRET as the machine id, or keeps a generated one on the volume', async () => {
    const { getMachineId } = await import('./storage.ts')

    const generated = await getMachineId()
    await expect(getMachineId()).resolves.toBe(generated)

    vi.stubEnv('KUBB_RUNNER_SECRET', 'fixed')
    await expect(getMachineId()).resolves.toBe('fixed')
  })
})
