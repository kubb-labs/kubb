import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { format } from 'node:util'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const keychain = vi.hoisted(() => ({
  items: new Map<string, string>(),
  available: true,
  pending: undefined as Promise<string | null> | undefined,
  pendingSet: undefined as Promise<void> | undefined,
}))

vi.mock('@napi-rs/keyring', () => ({
  AsyncEntry: class {
    readonly account: string

    constructor(_service: string, account: string) {
      this.account = account
    }
    async setPassword(password: string) {
      if (!keychain.available) throw new Error("Couldn't access platform storage: AccessDenied")
      await keychain.pendingSet
      keychain.items.set(this.account, password)
    }
    async getPassword() {
      if (!keychain.available) throw new Error("Couldn't access platform storage: AccessDenied")
      // A slow keychain: the read waits, then answers with what it holds.
      if (keychain.pending) await keychain.pending
      return keychain.items.get(this.account) ?? null
    }
    async deletePassword() {
      return keychain.items.delete(this.account)
    }
  },
}))

import {
  clearCredentials,
  getCredentialsPath,
  getMachineId,
  getProjectKubbHome,
  getProjectRoot,
  getTokenStore,
  readCredentials,
  redactSecrets,
  updateCredentials,
  writeCredentials,
} from './credentials.ts'

let home: string

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'kubb-home-'))
  keychain.items.clear()
  keychain.available = true
  keychain.pending = undefined
  keychain.pendingSet = undefined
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
    expect((await stat(path.join(getProjectKubbHome(), 'machine-secret'))).mode & 0o777).toBe(0o600)
  })
})

describe('clearCredentials', () => {
  it('keeps a credential stored since under another token, and forgets the one it was given', async () => {
    const stored = { studioUrl: 'https://kubb.studio', token: 'new-token', runnerId: '1', runnerSlug: 'brave-otter' }
    await writeCredentials(stored)

    await clearCredentials('rejected-token')
    await expect(readCredentials()).resolves.toMatchObject({ token: 'new-token' })

    await clearCredentials('new-token')
    await expect(readCredentials()).resolves.toBeNull()
  })
})

describe('readCredentials', () => {
  const released = { studioUrl: 'https://kubb.studio', token: 'token', runnerId: '1', runnerSlug: 'brave-otter' }

  it('reads credentials written before token refresh and runner keys, and stores the project folder', async () => {
    await writeCredentials(released)

    await expect(readCredentials()).resolves.toStrictEqual({ ...released, project: getProjectRoot() })
  })

  it('treats a credential without a runner ID as not paired', async () => {
    await writeCredentials({ studioUrl: 'https://kubb.studio', token: 'token', agentId: '1', agentSlug: 'brave-otter' } as never)

    await expect(readCredentials()).resolves.toBeNull()
  })

  it('keeps the token and the runner key in the keychain and out of the credential file, and forgets them on clear', async () => {
    await writeCredentials({ ...released, privateKey: 'pem' })

    const file = JSON.parse(await readFile(getCredentialsPath(), 'utf8'))
    expect(file).not.toHaveProperty('token')
    expect(file).not.toHaveProperty('privateKey')
    await expect(readCredentials()).resolves.toMatchObject({ token: 'token', privateKey: 'pem' })
    await expect(getTokenStore()).resolves.toBe('the system keychain')

    await clearCredentials()
    expect(keychain.items.size).toBe(0)
  })

  it('keeps the token and the runner key in the credential file when the keychain refuses them', async () => {
    keychain.available = false
    await writeCredentials({ ...released, privateKey: 'pem' })

    expect(JSON.parse(await readFile(getCredentialsPath(), 'utf8'))).toMatchObject({ token: 'token', privateKey: 'pem' })
    await expect(readCredentials()).resolves.toMatchObject({ token: 'token', privateKey: 'pem' })
    await expect(getTokenStore()).resolves.toBe(getCredentialsPath())
  })

  it('reads a token an older Kubb left in the credential file, and moves it to the keychain on the next write', async () => {
    await writeFile(getCredentialsPath(), JSON.stringify(released))

    await expect(readCredentials()).resolves.toMatchObject({ token: 'token' })

    await updateCredentials((current) => current && { ...current, token: 'refreshed' })
    expect(JSON.parse(await readFile(getCredentialsPath(), 'utf8'))).not.toHaveProperty('token')
    await expect(readCredentials()).resolves.toMatchObject({ token: 'refreshed' })
  })

  it('treats a credential as not paired when the keychain that holds its token does not answer', async () => {
    await writeCredentials(released)
    keychain.available = false

    await expect(readCredentials()).resolves.toBeNull()
  })

  it.skipIf(process.platform === 'win32')('lets only the owner read the credential file, also one an older Kubb wrote', async () => {
    await writeFile(getCredentialsPath(), JSON.stringify(released), { mode: 0o644 })
    await writeCredentials(released)

    expect((await stat(getCredentialsPath())).mode & 0o777).toBe(0o600)
  })
})

describe('updateCredentials', () => {
  it('drops its write and leaves the lock alone after another process took the lock over', async () => {
    let answer = (_key: string | null) => {}
    keychain.pending = new Promise<string | null>((resolve) => (answer = resolve))
    await writeCredentials(stored)
    const lock = path.join(getProjectKubbHome(), 'credentials.lock')

    const paused = updateCredentials((current) => current && { ...current, token: 'stale' })
    await vi.waitFor(async () => expect(await readFile(path.join(lock, 'owner'), 'utf8')).toBeTruthy())
    // What a second process does once the first one's lock looks abandoned.
    await rm(lock, { recursive: true })
    await mkdir(lock)
    await writeFile(path.join(lock, 'owner'), 'other-process')

    answer(null)
    await expect(paused).rejects.toThrow(/took over/)
    await expect(readCredentials()).resolves.toMatchObject({ token: 'token' })
    await expect(readFile(path.join(lock, 'owner'), 'utf8')).resolves.toBe('other-process')
  })

  it('drops its file write when the lock is taken over while the keychain saves the key', async () => {
    await writeCredentials(stored)
    let saved = () => {}
    keychain.pendingSet = new Promise<void>((resolve) => (saved = resolve))
    const lock = path.join(getProjectKubbHome(), 'credentials.lock')

    const paused = updateCredentials((current) => current && { ...current, token: 'stale', privateKey: 'pem' })
    await vi.waitFor(async () => expect(await readFile(path.join(lock, 'owner'), 'utf8')).toBeTruthy())
    await rm(lock, { recursive: true })
    await mkdir(lock)
    await writeFile(path.join(lock, 'owner'), 'other-process')

    saved()
    await expect(paused).rejects.toThrow(/took over/)
    await expect(readCredentials()).resolves.toMatchObject({ token: 'token' })
  })

  it('keeps its lock fresh while a slow keychain call holds it past the stale age', async () => {
    let answer = (_key: string | null) => {}
    keychain.pending = new Promise<string | null>((resolve) => (answer = resolve))
    await writeCredentials({ studioUrl: 'https://kubb.studio', token: 'token', runnerId: '1', runnerSlug: 'brave-otter' })
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const lock = path.join(getProjectKubbHome(), 'credentials.lock')

    const update = updateCredentials((current) => current)
    await vi.waitFor(async () => expect(await stat(lock)).toBeDefined())
    vi.advanceTimersByTime(11_000)
    await vi.waitFor(async () => expect(Date.now() - (await stat(lock)).mtimeMs).toBeLessThan(10_000))

    answer(null)
    await update
    vi.useRealTimers()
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
