import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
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

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return { ...actual, readdir: vi.fn(actual.readdir) }
})

vi.mock('@napi-rs/keyring', () => ({
  AsyncEntry: class {
    constructor(
      readonly service: string,
      readonly account: string,
    ) {}
    async setPassword(password: string) {
      if (!keychain.available) throw new Error("Couldn't access platform storage: AccessDenied")
      await keychain.pendingSet
      keychain.items.set(this.account, password)
    }
    async getPassword() {
      if (!keychain.available) throw new Error("Couldn't access platform storage: AccessDenied")
      if (keychain.pending) return keychain.pending
      return keychain.items.get(this.account) ?? null
    }
    async deletePassword() {
      return keychain.items.delete(this.account)
    }
  },
}))

import { stopCommand } from '../../commands/studio/background.ts'
import {
  clearCredentials,
  getCredentialsPath,
  getMachineId,
  getProjectKubbHome,
  getProjectRoot,
  migrateLegacyProjectHome,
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
    await writeCredentials({ studioUrl: 'https://kubb.studio', token: 'token', agentId: '1', agentSlug: 'brave-otter' })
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
    const stored = { studioUrl: 'https://kubb.studio', token: 'new-token', agentId: '1', agentSlug: 'brave-otter' }
    await writeCredentials(stored)

    await clearCredentials('rejected-token')
    await expect(readCredentials()).resolves.toMatchObject({ token: 'new-token' })

    await clearCredentials('new-token')
    await expect(readCredentials()).resolves.toBeNull()
  })
})

describe('readCredentials', () => {
  const released = { studioUrl: 'https://kubb.studio', token: 'token', agentId: '1', agentSlug: 'brave-otter' }

  it('reads credentials written before token refresh and agent keys', async () => {
    await writeCredentials(released)

    await expect(readCredentials()).resolves.toStrictEqual(released)
  })

  it('keeps the agent key in the keychain and out of the credential file, and forgets it on clear', async () => {
    await writeCredentials({ ...released, privateKey: 'pem' })

    expect(JSON.parse(await readFile(getCredentialsPath(), 'utf8'))).not.toHaveProperty('privateKey')
    await expect(readCredentials()).resolves.toMatchObject({ privateKey: 'pem' })

    await clearCredentials()
    expect(keychain.items.size).toBe(0)
  })

  it('keeps the agent key in the credential file when the keychain refuses it', async () => {
    keychain.available = false
    await writeCredentials({ ...released, privateKey: 'pem' })

    expect(JSON.parse(await readFile(getCredentialsPath(), 'utf8'))).toMatchObject({ privateKey: 'pem' })
    await expect(readCredentials()).resolves.toMatchObject({ privateKey: 'pem' })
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
    await writeCredentials({ studioUrl: 'https://kubb.studio', token: 'token', agentId: '1', agentSlug: 'brave-otter' })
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

  const stored = { studioUrl: 'https://kubb.studio', token: 'token', agentId: '1', agentSlug: 'brave-otter' }

  it('keeps both changes when a token refresh and a permission change overlap', async () => {
    await writeCredentials(stored)

    await Promise.all([
      updateCredentials((current) => current && { ...current, token: 'refreshed' }),
      updateCredentials((current) => current && { ...current, projects: { '/project': { allowWrite: false } } }),
    ])

    await expect(readCredentials()).resolves.toMatchObject({ token: 'refreshed', projects: { '/project': { allowWrite: false } } })
  })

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
    const key = ['-----BEGIN PRIVATE KEY-----', body, [...body].reverse().join(''), '-----END PRIVATE KEY-----'].join(newline)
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

  it('moves the folder and keychain item an older CLI keyed by the subfolder', async () => {
    const subfolder = path.join(project, 'src/api')
    const legacy = getProjectKubbHome(subfolder)
    await mkdir(legacy, { recursive: true })
    await writeFile(path.join(legacy, 'machine-secret'), 'legacy-secret')
    keychain.items.set(legacy, 'legacy-key')
    vi.spyOn(process, 'cwd').mockReturnValue(subfolder)

    await migrateLegacyProjectHome()

    expect(await getMachineId()).toBe('legacy-secret')
    expect(getProjectKubbHome()).toBe(getProjectKubbHome(project))
    await expect(stat(legacy)).rejects.toThrow()
    expect(keychain.items.get(getProjectKubbHome(project))).toBe('legacy-key')
    expect(keychain.items.has(legacy)).toBe(false)
  })

  it('keeps the legacy folder when the keychain cannot take the key yet, and finishes on the next run', async () => {
    const subfolder = path.join(project, 'src/api')
    const legacy = getProjectKubbHome(subfolder)
    await writeFile(path.join(legacy, 'machine-secret'), 'legacy-secret')
    keychain.items.set(legacy, 'legacy-key')
    vi.spyOn(process, 'cwd').mockReturnValue(subfolder)
    const refused = Promise.reject(new Error('keychain locked'))
    refused.catch(() => undefined)
    keychain.pendingSet = refused

    await migrateLegacyProjectHome()

    expect(await stat(legacy)).toBeTruthy()
    expect(keychain.items.get(legacy)).toBe('legacy-key')

    keychain.pendingSet = undefined
    await migrateLegacyProjectHome()

    await expect(stat(legacy)).rejects.toThrow()
    expect(keychain.items.get(getProjectKubbHome(project))).toBe('legacy-key')
    expect(await getMachineId()).toBe('legacy-secret')
  })

  it('finishes a migration that stopped after moving some entries', async () => {
    const subfolder = path.join(project, 'src/api')
    const legacy = getProjectKubbHome(subfolder)
    const current = getProjectKubbHome(project)
    await writeFile(path.join(current, 'machine-secret'), 'legacy-secret')
    await writeFile(path.join(current, 'migrated-from'), JSON.stringify({ legacy, cwd: subfolder }))
    await writeFile(
      path.join(legacy, 'credentials.json'),
      JSON.stringify({ studioUrl: 'https://kubb.studio', token: 'legacy-token', agentId: 'a', agentSlug: 'a' }),
    )
    vi.spyOn(process, 'cwd').mockReturnValue(subfolder)

    await migrateLegacyProjectHome()

    expect(await readCredentials()).toMatchObject({ token: 'legacy-token' })
    await expect(stat(legacy)).rejects.toThrow()
    await expect(stat(path.join(current, 'migrated-from'))).rejects.toThrow()
  })

  it('finishes from the project root a migration that a subfolder run started', async () => {
    const subfolder = path.join(project, 'src/api')
    const legacy = getProjectKubbHome(subfolder)
    const current = getProjectKubbHome(project)
    await writeFile(path.join(current, 'machine-secret'), 'legacy-secret')
    await writeFile(path.join(current, 'migrated-from'), JSON.stringify({ legacy, cwd: subfolder }))
    keychain.items.set(legacy, 'legacy-key')
    vi.spyOn(process, 'cwd').mockReturnValue(project)

    await migrateLegacyProjectHome()

    await expect(stat(legacy)).rejects.toThrow()
    expect(keychain.items.get(current)).toBe('legacy-key')
    await expect(stat(path.join(current, 'migrated-from'))).rejects.toThrow()
  })

  it('keeps the legacy folder when the keychain is unreadable and the credential file holds no key', async () => {
    const subfolder = path.join(project, 'src/api')
    const legacy = getProjectKubbHome(subfolder)
    await writeFile(path.join(legacy, 'machine-secret'), 'legacy-secret')
    keychain.items.set(legacy, 'legacy-key')
    keychain.available = false
    vi.spyOn(process, 'cwd').mockReturnValue(subfolder)

    await migrateLegacyProjectHome()

    expect(await stat(legacy)).toBeTruthy()
    expect(keychain.items.get(legacy)).toBe('legacy-key')

    keychain.available = true
    await migrateLegacyProjectHome()

    await expect(stat(legacy)).rejects.toThrow()
    expect(keychain.items.get(getProjectKubbHome(project))).toBe('legacy-key')
  })

  it('stops and keeps the legacy folder when an entry cannot be moved, and finishes on the next run', async () => {
    const subfolder = path.join(project, 'src/api')
    const legacy = getProjectKubbHome(subfolder)
    const current = getProjectKubbHome(project)
    await writeFile(path.join(legacy, 'machine-secret'), 'legacy-secret')
    // A folder cannot be renamed onto a folder that is not empty, so this move fails.
    await mkdir(path.join(legacy, 'cache'), { recursive: true })
    await writeFile(path.join(legacy, 'cache/a'), 'legacy')
    await mkdir(path.join(current, 'cache'), { recursive: true })
    await writeFile(path.join(current, 'cache/b'), 'current')
    vi.spyOn(process, 'cwd').mockReturnValue(subfolder)

    await expect(migrateLegacyProjectHome()).rejects.toThrow()
    expect(await readFile(path.join(legacy, 'cache/a'), 'utf8')).toBe('legacy')
    expect(await stat(path.join(current, 'migrated-from'))).toBeTruthy()

    await rm(path.join(current, 'cache'), { recursive: true })
    await migrateLegacyProjectHome()

    await expect(stat(legacy)).rejects.toThrow()
    expect(await getMachineId()).toBe('legacy-secret')
  })

  it('finishes from another subfolder a migration that a different subfolder run started', async () => {
    const first = path.join(project, 'src/api')
    const second = path.join(project, 'src/web')
    await mkdir(second, { recursive: true })
    const legacy = getProjectKubbHome(first)
    const current = getProjectKubbHome(project)
    await writeFile(path.join(current, 'machine-secret'), 'legacy-secret')
    await writeFile(path.join(current, 'migrated-from'), JSON.stringify({ legacy, cwd: first }))
    keychain.items.set(legacy, 'legacy-key')
    vi.spyOn(process, 'cwd').mockReturnValue(second)

    await migrateLegacyProjectHome()

    await expect(stat(legacy)).rejects.toThrow()
    expect(keychain.items.get(current)).toBe('legacy-key')
    await expect(stat(path.join(current, 'migrated-from'))).rejects.toThrow()
  })

  it('stops and keeps the legacy folder when it cannot be read, and finishes on the next run', async () => {
    const subfolder = path.join(project, 'src/api')
    const legacy = getProjectKubbHome(subfolder)
    await writeFile(path.join(legacy, 'machine-secret'), 'legacy-secret')
    vi.spyOn(process, 'cwd').mockReturnValue(subfolder)
    vi.mocked(readdir).mockRejectedValueOnce(Object.assign(new Error('EIO'), { code: 'EIO' }))

    await expect(migrateLegacyProjectHome()).rejects.toThrow('EIO')
    expect(await readFile(path.join(legacy, 'machine-secret'), 'utf8')).toBe('legacy-secret')

    await migrateLegacyProjectHome()

    await expect(stat(legacy)).rejects.toThrow()
    expect(await getMachineId()).toBe('legacy-secret')
  })

  it('moves the folder once when two runs migrate at the same time', async () => {
    const subfolder = path.join(project, 'src/api')
    const legacy = getProjectKubbHome(subfolder)
    await writeFile(path.join(legacy, 'machine-secret'), 'legacy-secret')
    vi.spyOn(process, 'cwd').mockReturnValue(subfolder)

    await Promise.all([migrateLegacyProjectHome(), migrateLegacyProjectHome()])

    expect(await getMachineId()).toBe('legacy-secret')
    await expect(stat(legacy)).rejects.toThrow()
  })

  it('leaves a project root that was paired on its own alone', async () => {
    const subfolder = path.join(project, 'src/api')
    const legacy = getProjectKubbHome(subfolder)
    await writeFile(path.join(legacy, 'machine-secret'), 'legacy-secret')
    await writeFile(path.join(getProjectKubbHome(project), 'machine-secret'), 'root-secret')
    vi.spyOn(process, 'cwd').mockReturnValue(subfolder)

    await migrateLegacyProjectHome()

    expect(await getMachineId()).toBe('root-secret')
    expect(await stat(legacy)).toBeTruthy()
  })

  it('still moves the legacy folder through kubb studio stop when the root folder exists but is empty', async () => {
    const subfolder = path.join(project, 'src/api')
    const legacy = getProjectKubbHome(subfolder)
    await writeFile(
      path.join(legacy, 'credentials.json'),
      JSON.stringify({ studioUrl: 'https://kubb.studio', token: 'legacy-token', agentId: 'a', agentSlug: 'a' }),
    )
    // An empty root folder, as `getProjectKubbHome` leaves after a status or stop call by an earlier CLI.
    getProjectKubbHome(project)
    vi.spyOn(process, 'cwd').mockReturnValue(subfolder)

    using _log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await (stopCommand as unknown as { run: () => Promise<void> }).run()

    expect(await readCredentials()).toMatchObject({ token: 'legacy-token' })
    await expect(stat(legacy)).rejects.toThrow()
  })

  it('keeps the permissions saved under the subfolder for a later run from the project root', async () => {
    const subfolder = path.join(project, 'src/api')
    const legacy = getProjectKubbHome(subfolder)
    const projects = { [subfolder]: { allowRead: true } }
    await writeFile(
      path.join(legacy, 'credentials.json'),
      JSON.stringify({ studioUrl: 'https://kubb.studio', token: 't', agentId: 'a', agentSlug: 'a', projects }),
    )
    vi.spyOn(process, 'cwd').mockReturnValue(subfolder)
    await migrateLegacyProjectHome()

    vi.spyOn(process, 'cwd').mockReturnValue(project)

    expect((await readCredentials())?.projects?.[project]).toStrictEqual({ allowRead: true })
  })
})
