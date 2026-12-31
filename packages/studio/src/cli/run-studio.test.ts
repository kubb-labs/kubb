import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Diagnostics } from '@kubb/core'
import { CredentialStore } from './credentials.ts'
import { runStudio } from './run-studio.ts'

let home: string

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'kubb-home-'))
  vi.stubEnv('KUBB_HOME', home)
})

afterEach(async () => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
  await rm(home, { recursive: true, force: true })
})

describe('runStudio', () => {
  it.each([
    ['the paired Studio without --url', undefined, 'http://localhost:4002'],
    ['--url over the paired Studio', 'https://studio.example.com', 'https://studio.example.com'],
  ])('uses %s', async (_case, url, expected) => {
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')
    using _paired = vi.spyOn(CredentialStore.prototype, 'readStudioUrl').mockResolvedValue('http://localhost:4002')
    const action = vi.fn(async () => {})

    await runStudio({ url, logLevel: 'silent' }, action)

    expect(action).toHaveBeenCalledWith(expect.objectContaining({ studioUrl: expected }))
  })

  it('uses the hosted Studio when the project is not paired', async () => {
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')
    const action = vi.fn(async () => {})

    await runStudio({ logLevel: 'silent' }, action)

    expect(action).toHaveBeenCalledWith(expect.objectContaining({ studioUrl: 'https://kubb.studio' }))
  })

  it('prints the help of a failure and sets the exit code', async () => {
    vi.stubEnv('KUBB_DISABLE_TELEMETRY', '1')
    const printed = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failure = new Diagnostics.Error({ code: Diagnostics.code.unknown, severity: 'error', message: 'Studio is down.', help: 'Try again later.' })

    await runStudio({ logLevel: 'silent' }, async () => Promise.reject(failure), { json: true })

    expect(printed.mock.calls.join('\n')).toContain('fix: Try again later.')
    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
  })
})
