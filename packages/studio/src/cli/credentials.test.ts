import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { format } from 'node:util'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  clearCredentials,
  getCredentialsPath,
  getMachineId,
  getProjectKubbHome,
  getProjectRoot,
  readCredentials,
  redactSecrets,
  updateCredentials,
  writeCredentials,
} from './credentials.ts'

let home: string

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'kubb-home-'))
  vi.stubEnv('KUBB_HOME', home)
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await rm(home, { recursive: true, force: true })
})

describe('getMachineId', () => {
  it('keeps one id per project, even after the credential is cleared', async () => {
    const id = await getMachineId()
    await writeCredentials({ studioUrl: 'https://kubb.studio', token: 'token', runnerId: '1', runnerSlug: 'brave-otter' })
    await clearCredentials()

    expect(id).toMatch(/^[0-9a-f]{64}$/)
    await expect(getMachineId()).resolves.toBe(id)
  })

  it.skipIf(process.platform === 'win32')('keeps the secret in a folder only its owner can open', async () => {
    await getMachineId()

    expect((await stat(getProjectKubbHome())).mode & 0o777).toBe(0o700)
    expect((await readFile(path.join(getProjectKubbHome(), 'machine-secret'), 'utf8')).length).toBe(64)
  })
})

describe('clearCredentials', () => {
  it('keeps a credential stored since under another token, and forgets the one it was given', async () => {
    const stored = { studioUrl: 'https://kubb.studio', token: 'new-token', runnerId: '1', runnerSlug: 'brave-otter' }
    await writeCredentials(stored)

    await clearCredentials('rejected-token')
    await expect(readCredentials()).resolves.toMatchObject({ token: 'new-token' })

    await clearCredentials('new-token')
    await expect(readCredentials()).resolves.toBeUndefined()
  })
})

describe('readCredentials', () => {
  const released = { studioUrl: 'https://kubb.studio', token: 'token', runnerId: '1', runnerSlug: 'brave-otter' }

  it('reads credentials written before token refresh and runner keys, and stores the project folder', async () => {
    await writeCredentials(released)

    await expect(readCredentials()).resolves.toStrictEqual({ ...released, project: getProjectRoot() })
  })

  it('leaves out a stored member that holds another type, such as null', async () => {
    await writeCredentials({
      ...released,
      organizationSlug: null,
      expiresAt: 42,
      pairedWith: 'browser',
      projects: { '/project': { allowRead: true, allowWrite: 'yes' } },
    } as never)

    await expect(readCredentials()).resolves.toStrictEqual({ ...released, project: getProjectRoot(), projects: { '/project': { allowRead: true } } })
  })

  it('treats a credential without a runner ID as not paired', async () => {
    await writeCredentials({ studioUrl: 'https://kubb.studio', token: 'token', agentId: '1', agentSlug: 'brave-otter' } as never)

    await expect(readCredentials()).resolves.toBeUndefined()
  })

  it('keeps the runner key in the credential file and forgets it on clear', async () => {
    await writeCredentials({ ...released, privateKey: 'pem' })

    expect(JSON.parse(await readFile(getCredentialsPath(), 'utf8'))).toMatchObject({ privateKey: 'pem' })
    await expect(readCredentials()).resolves.toMatchObject({ privateKey: 'pem' })

    await clearCredentials()
    await expect(readCredentials()).resolves.toBeUndefined()
  })
})

describe('updateCredentials', () => {
  it('drops its write and leaves the lock alone after another process took the lock over', async () => {
    await writeCredentials(stored)
    const lock = path.join(getProjectKubbHome(), 'credentials.lock')

    const paused = updateCredentials((current) => {
      // What a second process does once the first one's lock looks abandoned.
      rmSync(lock, { recursive: true })
      mkdirSync(lock)
      writeFileSync(path.join(lock, 'owner'), 'other-process')

      return current && { ...current, token: 'stale' }
    })

    await expect(paused).rejects.toThrow(/took over/)
    await expect(readCredentials()).resolves.toMatchObject({ token: 'token' })
    await expect(readFile(path.join(lock, 'owner'), 'utf8')).resolves.toBe('other-process')
  })

  const stored = { studioUrl: 'https://kubb.studio', token: 'token', runnerId: '1', runnerSlug: 'brave-otter' }

  it('lets two writers take over a lock left by a process that died, one after the other', async () => {
    await writeCredentials(stored)
    const lock = path.join(getProjectKubbHome(), 'credentials.lock')
    await mkdir(lock)
    const longAgo = new Date(Date.now() - 60_000)
    await utimes(lock, longAgo, longAgo)

    await Promise.all([
      updateCredentials((current) => current && { ...current, token: 'refreshed' }),
      updateCredentials((current) => current && { ...current, projects: { '/project': { allowWrite: false } } }),
    ])

    await expect(readCredentials()).resolves.toMatchObject({ token: 'refreshed', projects: { '/project': { allowWrite: false } } })
  })
})

describe('redactSecrets', () => {
  const body = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7'

  it.each(['\n', '\r\n'])('hides a private key with %j line endings, printed raw or inside an inspected object', (newline) => {
    const key = ['-----BEGIN PRIVATE KEY-----', body, Array.from(body).toReversed().join(''), '-----END PRIVATE KEY-----'].join(newline)
    const text = `${key} ${format({ nested: { privateKey: key } })} token-abc`

    const redacted = redactSecrets(text, [undefined, key])

    expect(redacted).not.toContain(body)
    expect(redacted).toContain('token-abc')
  })
})

describe('project identity', () => {
  let project: string

  beforeEach(async () => {
    project = await mkdtemp(path.join(tmpdir(), 'kubb-project-'))
    await mkdir(path.join(project, 'src/api'), { recursive: true })
    await writeFile(path.join(project, 'kubb.config.ts'), 'export default {}\n')
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(project, { recursive: true, force: true })
  })

  it('uses the folder of the discovered config, so a subfolder shares the pairing', async () => {
    vi.spyOn(process, 'cwd').mockReturnValue(project)
    const fromRoot = getProjectKubbHome()
    const secret = await getMachineId()

    vi.spyOn(process, 'cwd').mockReturnValue(path.join(project, 'src/api'))

    expect(getProjectRoot()).toBe(project)
    expect(getProjectKubbHome()).toBe(fromRoot)
    expect(await getMachineId()).toBe(secret)
  })
})
