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
  pendingTokenSet: undefined as Promise<void> | undefined,
  /** Account endings the keychain refuses to store, such as `:token`. */
  refused: [] as Array<string>,
}))

vi.mock('@napi-rs/keyring', () => ({
  AsyncEntry: class {
    readonly account: string

    constructor(_service: string, account: string) {
      this.account = account
    }
    async setPassword(password: string) {
      if (!keychain.available) throw new Error("Couldn't access platform storage: AccessDenied")
      if (keychain.refused.some((ending) => this.account.endsWith(ending))) throw new Error('The keychain refused the item')
      await keychain.pendingSet
      if (this.account.endsWith(':token')) await keychain.pendingTokenSet
      keychain.items.set(this.account, password)
    }
    async getPassword() {
      if (!keychain.available) throw new Error("Couldn't access platform storage: AccessDenied")
      // A slow keychain: the read waits, then answers with what it holds.
      if (keychain.pending) await keychain.pending
      return keychain.items.get(this.account) ?? null
    }
    async deletePassword() {
      if (!keychain.available) throw new Error("Couldn't access platform storage: AccessDenied")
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
  saveRefreshedToken,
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
  keychain.pendingTokenSet = undefined
  keychain.refused = []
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

  it('forgets a rejected token when the keychain that holds it does not answer, and says the token is still there', async () => {
    await writeCredentials({ studioUrl: 'https://kubb.studio', token: 'token', runnerId: '1', runnerSlug: 'brave-otter' })
    keychain.available = false

    await expect(clearCredentials('other-token')).resolves.toBe(true)
    await expect(readFile(getCredentialsPath(), 'utf8')).resolves.toContain('brave-otter')

    await expect(clearCredentials('token')).resolves.toBe(false)
    await expect(readFile(getCredentialsPath(), 'utf8')).rejects.toThrow(/ENOENT/)
  })

  it('resolves true when the token was in the credential file, with no keychain', async () => {
    keychain.available = false
    await writeCredentials({ studioUrl: 'https://kubb.studio', token: 'token', runnerId: '1', runnerSlug: 'brave-otter' })

    await expect(clearCredentials()).resolves.toBe(true)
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

  it('keeps only the secret the keychain refuses in the credential file', async () => {
    keychain.refused = [':token']
    await writeCredentials({ ...released, privateKey: 'pem' })

    const file = JSON.parse(await readFile(getCredentialsPath(), 'utf8'))
    expect(file).toMatchObject({ token: 'token' })
    expect(file).not.toHaveProperty('privateKey')
    await expect(readCredentials()).resolves.toMatchObject({ token: 'token', privateKey: 'pem' })
  })

  it('treats a token that is not a string as not paired', async () => {
    await writeFile(getCredentialsPath(), JSON.stringify({ ...released, token: 123 }))

    await expect(readCredentials()).resolves.toBeNull()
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

  it('does not use a token that a writer left in the keychain after it lost the lock', async () => {
    await writeCredentials(stored)
    let saved = () => {}
    keychain.pendingTokenSet = new Promise<void>((resolve) => (saved = resolve))
    const lock = path.join(getProjectKubbHome(), 'credentials.lock')

    const paused = updateCredentials((current) => current && { ...current, token: 'stale' })
    await vi.waitFor(async () => expect(await readFile(path.join(lock, 'owner'), 'utf8')).toBeTruthy())
    await rm(lock, { recursive: true })
    await mkdir(lock)
    await writeFile(path.join(lock, 'owner'), 'other-process')

    saved()
    await expect(paused).rejects.toThrow(/took over/)
    expect([...keychain.items.values()]).toContain('stale')
    await expect(readCredentials()).resolves.toBeNull()
  })

  it('passes null to an update when the keychain that holds the token does not answer', async () => {
    await writeCredentials(stored)
    keychain.available = false

    await expect(updateCredentials((current) => current)).resolves.toBeNull()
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

describe('saveRefreshedToken', () => {
  const paired = { studioUrl: 'https://kubb.studio', token: 'token', runnerId: '1', runnerSlug: 'brave-otter', privateKey: 'pem' }
  const refreshed = { token: 'refreshed', issuedAt: '2026-01-01T00:00:00.000Z', expiresAt: '2026-01-08T00:00:00.000Z' }

  it('saves the new token in the keychain, and keeps the runner key and the permissions', async () => {
    await writeCredentials({ ...paired, projects: { '/project': { allowWrite: true } } })

    await saveRefreshedToken(refreshed, ['token'])

    expect(JSON.parse(await readFile(getCredentialsPath(), 'utf8'))).not.toHaveProperty('token')
    await expect(readCredentials()).resolves.toMatchObject({ ...refreshed, privateKey: 'pem', projects: { '/project': { allowWrite: true } } })
  })

  it('saves the new token in the file when the keychain that holds the old one does not answer', async () => {
    await writeCredentials(paired)
    keychain.available = false

    await saveRefreshedToken(refreshed, ['token'])

    expect(JSON.parse(await readFile(getCredentialsPath(), 'utf8'))).toMatchObject({ token: 'refreshed' })
    await expect(readCredentials()).resolves.toMatchObject({ token: 'refreshed' })

    // The runner key never left the keychain, and the token in the file wins over the old one there.
    keychain.available = true
    await expect(readCredentials()).resolves.toMatchObject({ token: 'refreshed', privateKey: 'pem' })
  })

  it('saves the new token when the keychain lost its item', async () => {
    await writeCredentials(paired)
    keychain.items.clear()

    await saveRefreshedToken(refreshed, ['token'])

    await expect(readCredentials()).resolves.toMatchObject({ token: 'refreshed' })
  })

  it('leaves a credential alone that holds another token, in the keychain or in the file', async () => {
    await writeCredentials(paired)
    await saveRefreshedToken(refreshed, ['other-token'])
    await expect(readCredentials()).resolves.toMatchObject({ token: 'token' })

    keychain.available = false
    await writeCredentials(paired)
    await saveRefreshedToken(refreshed, ['other-token'])
    await expect(readCredentials()).resolves.toMatchObject({ token: 'token' })
  })

  it('writes nothing for a project that is not paired', async () => {
    await saveRefreshedToken(refreshed, ['token'])

    await expect(readFile(getCredentialsPath(), 'utf8')).rejects.toThrow(/ENOENT/)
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
