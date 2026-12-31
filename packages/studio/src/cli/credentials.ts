import { hash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'
import { findConfigFile, getConfigFolder, isPlainObject } from '@kubb/core/internal'
import { resolveKubbDir } from '@kubb/core/internal/terminal'
import { getErrorCode } from '@internals/utils'
import type { RunnerPermission } from '../protocol.ts'

/**
 * The folder that identifies a Studio project: the folder of the Kubb config that `findConfigFile`
 * finds from `cwd`, walking up like `kubb generate` does. Falls back to `cwd` when there is no config.
 * Every subfolder of a project shares one pairing, machine secret, and background worker.
 */
export function getProjectRoot(cwd = process.cwd()): string {
  const file = findConfigFile(cwd)
  return file ? getConfigFolder(file) : path.resolve(cwd)
}

/**
 * Root for the credential and machine identity of the current project, inside `KUBB_HOME`.
 *
 * Studio runners are project connections, so two projects on one machine must not share the same
 * persisted token or machine secret.
 */
export function getProjectKubbHome(project = getProjectRoot()): string {
  return resolveKubbDir(path.join('projects', hash('sha256', project)))
}

const CREDENTIALS_FILENAME = 'credentials.json'

export type Credentials = {
  /**
   * The Studio instance this machine paired with. A different `--url` means re-pairing.
   */
  studioUrl: string
  /**
   * Bearer token for this machine. Never logged, never printed. Kept in the system keychain where
   * there is one, and in the credential file otherwise.
   */
  token: string
  /**
   * When `token` was issued, as an ISO date.
   */
  issuedAt?: string | undefined
  /** When `token` expires, as an ISO date. Absent for a token with no expiry, which is refreshed daily. */
  expiresAt?: string | undefined
  /** `code` when a one-time pairing code from an MCP client paired this machine, absent for a browser approval. */
  pairedWith?: 'code' | undefined
  /**
   * The runner key as a PKCS #8 PEM string, absent for a runner paired without one. Kept in the
   * system keychain where there is one, and in the credential file otherwise.
   */
  privateKey?: string | undefined
  runnerId: string
  runnerSlug: string
  /**
   * The organization that approved the pairing, absent when Studio sends none.
   */
  organizationSlug?: string | undefined
  /**
   * The {@link getProjectRoot} folder this credential belongs to, so `kubb studio list` can name it.
   * Absent in a credential saved before Kubb wrote it.
   */
  project?: string | undefined
  /**
   * Permissions the user has already granted, keyed by the absolute {@link getProjectRoot} path, so
   * the CLI asks once per project instead of on every run.
   */
  projects?: Record<string, Partial<Record<RunnerPermission, boolean>>> | undefined
}

/**
 * What the credential file holds: the credential without the secrets the keychain took.
 */
export type StoredCredentials = Partial<Credentials> & {
  /**
   * SHA-256 of the token the keychain holds, absent when the token is in this file. A keychain
   * token that does not match was written by a process that had lost the lock, and is not used.
   */
  tokenHash?: string | undefined
}

const STRING_KEYS = ['studioUrl', 'token', 'tokenHash', 'issuedAt', 'expiresAt', 'privateKey', 'runnerId', 'runnerSlug', 'organizationSlug', 'project'] as const

/** The members of a parsed credential file that hold the type {@link StoredCredentials} gives them. Any other member is left out. */
function toStoredCredentials(value: unknown): StoredCredentials {
  if (!isPlainObject(value)) return {}
  const strings = Object.fromEntries(STRING_KEYS.flatMap((key) => (typeof value[key] === 'string' ? [[key, value[key]]] : []))) as StoredCredentials

  return {
    ...strings,
    ...(value.pairedWith === 'code' && { pairedWith: 'code' as const }),
    ...(isPlainObject(value.projects) && { projects: toProjectPermissions(value.projects) }),
  }
}

function toProjectPermissions(projects: Record<string, unknown>): NonNullable<Credentials['projects']> {
  return Object.fromEntries(
    Object.entries(projects).flatMap(([project, permissions]) =>
      isPlainObject(permissions) ? [[project, Object.fromEntries(Object.entries(permissions).filter(([, granted]) => typeof granted === 'boolean'))]] : [],
    ),
  )
}

/**
 * Loads `@napi-rs/keyring`, an optional peer dependency. `undefined` when it is not installed, or its
 * native binary is missing for this platform.
 */
function loadKeyring() {
  return import('@napi-rs/keyring').catch(() => undefined)
}

/**
 * Reads the credential file in `home` without the keychain, keeping the members that hold the right type. `undefined`
 * when it is missing or unreadable.
 */
export async function readCredentialFile(home = getProjectKubbHome()): Promise<StoredCredentials | undefined> {
  try {
    return toStoredCredentials(JSON.parse(await readFile(path.join(home, CREDENTIALS_FILENAME), 'utf8')))
  } catch {
    return undefined
  }
}

/**
 * A secret as the credential file holds it, or undefined when it is not there or not a string.
 */
function fileSecret(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

/**
 * Whether `token` is the one the credential file stands for: the token in it, or the keychain token its hash names.
 */
function isStoredToken(file: StoredCredentials, token: string): boolean {
  const inFile = fileSecret(file.token)
  return inFile ? inFile === token : file.tokenHash === hash('sha256', token)
}

/**
 * The secrets of a credential that the keychain holds where there is one. Each is its own keychain
 * item, since Windows Credential Manager limits the size of one.
 */
type Secret = 'privateKey' | 'token'

/**
 * Writes `data` to a file only its owner can read, in one step, so no reader finds half a file.
 */
async function writePrivateFile(file: string, data: string): Promise<void> {
  const draft = `${file}.${randomUUID()}.tmp`
  await writeFile(draft, data, { mode: 0o600 })
  try {
    await rename(draft, file)
  } catch (error) {
    await rm(draft, { force: true })
    throw error
  }
}

const LOCK_STALE_MS = 10_000
const LOCK_RETRY_MS = 25

async function isStale(lock: string): Promise<boolean> {
  const { mtimeMs } = await stat(lock)
  return Date.now() - mtimeMs > LOCK_STALE_MS
}

/**
 * Marks the lock as fresh. A lock that is gone stays gone: its owner finds out at the next ownership check.
 */
async function touch(lock: string): Promise<void> {
  const now = new Date()
  try {
    await utimes(lock, now, now)
  } catch {
    // Nothing to renew.
  }
}

/**
 * Takes the lock and resolves `true`, or resolves `false` while another process holds it. A lock
 * older than {@link LOCK_STALE_MS} was left by a process that died, and is cleared for the next try.
 */
async function tryLock(lock: string): Promise<boolean> {
  const taken = await mkdir(lock).then(
    () => true,
    (error: unknown) => {
      if (getErrorCode(error) !== 'EEXIST') throw error
      return false
    },
  )
  if (taken) return true

  if (!(await isStale(lock).catch(() => false))) return false
  // Moving the lock aside is atomic: one contender takes it, and the others find it gone.
  const aside = `${lock}.${randomUUID()}`
  if (
    !(await rename(lock, aside).then(
      () => true,
      () => false,
    ))
  ) {
    return false
  }
  // A contender that was slower to look may have moved a live lock, which goes back.
  const cleared = (await isStale(aside)) ? rm(aside, { recursive: true, force: true }) : rename(aside, lock)
  await cleared.catch(() => undefined)

  return false
}

/**
 * The stored Kubb Studio credential of one project: the credential file in its Kubb home, and the
 * token and runner key in the system keychain where there is one.
 *
 * @example
 * ```ts
 * const store = new CredentialStore()
 * const credentials = await store.read()
 * ```
 */
export class CredentialStore {
  /** The {@link getProjectRoot} folder this credential belongs to. */
  readonly project: string
  /** The {@link getProjectKubbHome} folder that holds the credential file, the lock, and the machine secret. */
  readonly home: string

  constructor() {
    this.project = getProjectRoot()
    this.home = getProjectKubbHome(this.project)
  }

  /**
   * Absolute path of the credential file, so callers can name it in output without rebuilding it.
   */
  get path(): string {
    return path.join(this.home, CREDENTIALS_FILENAME)
  }

  /**
   * Reads the stored credential, or `undefined` when this machine has not paired yet or the file is
   * unreadable or corrupt. A bad file is treated as "not paired" so `kubb studio pair` can
   * overwrite it rather than the CLI dying on it. A keychain that does not answer reads as
   * "not paired" too.
   */
  async read(): Promise<Credentials | undefined> {
    const file = await readCredentialFile(this.home)
    // A credential saved before the runner rename has no `runnerId`, so the project pairs again.
    if (file?.runnerId === undefined) return undefined

    const [token, privateKey] = await Promise.all([this.#resolveSecret('token', file.token), this.#resolveSecret('privateKey', file.privateKey)])
    // A keychain token must match the hash in the file: a writer that lost the lock can leave another one there.
    if (!token || !isStoredToken(file, token)) return undefined

    const { tokenHash: _, runnerId, studioUrl, runnerSlug, ...stored } = file
    // A file without these two is still a pairing: an empty URL matches no Studio, so the project pairs again.
    return { ...stored, runnerId, studioUrl: studioUrl ?? '', runnerSlug: runnerSlug ?? '', token, ...(privateKey ? { privateKey } : {}) }
  }

  /**
   * The Studio this project paired with, read without the keychain, so a command can default to it.
   */
  async readStudioUrl(): Promise<string | undefined> {
    const stored = await readCredentialFile(this.home)
    return typeof stored?.studioUrl === 'string' && stored.studioUrl ? stored.studioUrl : undefined
  }

  /**
   * Where this project's token is kept, for output: the system keychain, or the path of the credential file.
   */
  async tokenLocation(): Promise<string> {
    const stored = await readCredentialFile(this.home)
    return stored && !fileSecret(stored.token) ? 'the system keychain' : this.path
  }

  /**
   * A tip to print under the token's location when the token is in the credential file because
   * `@napi-rs/keyring`, an optional package, is not installed. `undefined` otherwise.
   */
  async keychainTip(): Promise<string | undefined> {
    const stored = await readCredentialFile(this.home)
    if (!stored || !fileSecret(stored.token) || (await loadKeyring())) return undefined

    return 'Tip: install @napi-rs/keyring to keep the token in the system keychain, then pair again.'
  }

  /**
   * Writes the credential into the project folder, which only its owner can open. The token and the
   * runner key go to the system keychain instead when one accepts them, so a copy of the folder does
   * not carry them. It takes no lock: {@link CredentialStore.update} is the way to change a stored credential.
   */
  async write(credentials: Credentials): Promise<void> {
    const keyInKeychain = await this.#storeSecret('privateKey', credentials.privateKey)
    await this.#writeFile(credentials, { privateKey: keyInKeychain, token: await this.#storeSecret('token', credentials.token) })
  }

  /**
   * Applies `update` to the stored credential under a lock that every writer takes, so two processes
   * cannot overwrite each other's change. Returning nothing leaves the file as it is. Resolves what
   * `update` returned.
   */
  update<T extends Credentials | undefined>(update: (stored: Credentials | undefined) => T): Promise<T> {
    return this.#withLock(async (assertOwner) => {
      const next = update(await this.read())
      if (next) {
        // The keychain can keep this process waiting on a prompt, so ownership is checked again before every write.
        await assertOwner()
        const keyInKeychain = await this.#storeSecret('privateKey', next.privateKey)
        await assertOwner()
        const tokenInKeychain = await this.#storeSecret('token', next.token)
        // A token this write left in the keychain after losing the lock has no matching `tokenHash`, so no reader uses it.
        await assertOwner()
        await this.#writeFile(next, { privateKey: keyInKeychain, token: tokenInKeychain })
      }
      return next
    })
  }

  /**
   * Saves a refreshed token over the stored one when that is one of `replaced`, and leaves any other
   * credential alone. It needs no answer from the keychain: the file tells which token is stored, and
   * takes the new one when the keychain refuses it, so a worker that outlives the desktop session
   * still keeps its pairing. Only the token changes, so permissions saved meanwhile are kept.
   */
  saveRefreshedToken(refreshed: Pick<Credentials, 'token' | 'issuedAt' | 'expiresAt'>, replaced: ReadonlyArray<string>): Promise<void> {
    return this.#withLock(async (assertOwner) => {
      const file = await readCredentialFile(this.home)
      if (file?.runnerId === undefined || !replaced.some((token) => isStoredToken(file, token))) return

      const { tokenHash: _, ...stored } = file
      await assertOwner()
      const tokenInKeychain = await this.#storeSecret('token', refreshed.token)
      await assertOwner()
      // The runner key stays where it is: in the file when it was there, and in the keychain otherwise.
      await this.#writeFile(
        { ...(stored as Credentials), ...refreshed, privateKey: fileSecret(file.privateKey) },
        { privateKey: false, token: tokenInKeychain },
      )
    })
  }

  /**
   * Forgets the stored credential. Succeeds when there was nothing to forget. Given a `token`, a
   * credential another process stored since, with a different token, is kept. Resolves `false` when
   * the keychain may hold the token or the runner key and did not answer. An empty credential file
   * then stays, so a later call asks the keychain again.
   */
  clear(token?: string): Promise<boolean> {
    return this.#withLock(async (assertOwner) => {
      const stored = await readCredentialFile(this.home)
      // Compared without the keychain, so a rejected token is cleared also when the keychain does not answer.
      if (token && stored && !isStoredToken(stored, token)) return true
      await assertOwner()
      await rm(this.path, { force: true })
      const forgotten = await Promise.all((['token', 'privateKey'] as const).map((secret) => this.#forgetSecret(secret)))

      // A secret that is not in the file is in the keychain, where a refreshed token can leave the runner key alone.
      // A credential paired without a runner key reads the same, so it counts as left behind when no keychain answers.
      const inKeychain = stored && (!fileSecret(stored.token) || !fileSecret(stored.privateKey))
      const left = Boolean(inKeychain) && !forgotten.every(Boolean)
      // An empty file reads as not paired, and tells the next clear that the keychain still has to answer.
      if (left) await writePrivateFile(this.path, '{}')
      return !left
    })
  }

  /**
   * Reads this project's machine secret, creating it on first use. Pairing sends its hash, so pairing
   * the same project again rotates one runner's token instead of creating a second runner. It lives
   * apart from the credential, which {@link CredentialStore.clear} deletes, and in a file, so a
   * session that cannot reach the keychain still pairs as the same runner.
   */
  async machineId(): Promise<string> {
    const file = path.join(this.home, 'machine-secret')
    const stored = await readFile(file, 'utf8').catch(() => '')
    if (stored.trim()) return stored.trim()

    const secret = randomBytes(32).toString('hex')
    await writePrivateFile(file, secret)

    return secret
  }

  /**
   * Reads a secret from the file, or else from the keychain. `undefined` when neither holds it or the keychain does not answer.
   */
  async #resolveSecret(secret: Secret, inFile: unknown): Promise<string | undefined> {
    try {
      // A secret in the file wins: it is there because the keychain refused it, or an older Kubb wrote it.
      return fileSecret(inFile) ?? (await this.#readSecret(secret))
    } catch {
      return undefined
    }
  }

  /**
   * Saves `value` in the keychain. Resolves `false` when there is no value or no keychain takes it,
   * so the secret has to go into the credential file.
   */
  async #storeSecret(secret: Secret, value: string | undefined): Promise<boolean> {
    if (value === undefined) return false
    try {
      const entry = await this.#keychainEntry(secret)
      await entry?.setPassword(value)
      return entry !== undefined
    } catch {
      return false
    }
  }

  /**
   * Reads a secret from the keychain. `undefined` when it is not there, and rejects when the keychain does not answer.
   */
  async #readSecret(secret: Secret): Promise<string | undefined> {
    const entry = await this.#keychainEntry(secret)
    return (await entry?.getPassword()) ?? undefined
  }

  /**
   * Deletes a secret from the keychain. Resolves `false` when no keychain answers, so the secret may still be there.
   */
  async #forgetSecret(secret: Secret): Promise<boolean> {
    try {
      const entry = await this.#keychainEntry(secret)
      await entry?.deletePassword()
      return entry !== undefined
    } catch {
      return false
    }
  }

  #writeFile({ privateKey, token, ...credentials }: Credentials, inKeychain: Record<Secret, boolean>): Promise<void> {
    const stored = {
      ...credentials,
      ...(inKeychain.token ? { tokenHash: hash('sha256', token) } : { token }),
      ...(inKeychain.privateKey ? {} : { privateKey }),
      project: this.project,
    }
    return writePrivateFile(this.path, JSON.stringify(stored))
  }

  /**
   * The keychain item for a secret of this project: macOS Keychain, Windows Credential Manager, or
   * Secret Service on Linux. `undefined` when `@napi-rs/keyring` is not installed or has no binary for this platform.
   */
  async #keychainEntry(secret: Secret) {
    const keyring = await loadKeyring()
    // The runner key keeps the account it had before the token joined it in the keychain.
    const account = secret === 'privateKey' ? this.home : `${this.home}:${secret}`

    // Without Secret Service, Linux would fall back to the kernel keyring, which a reboot empties.
    return keyring ? new keyring.AsyncEntry('kubb-studio', account, { linux: { store: 'secret-service' } }) : undefined
  }

  /**
   * Runs `run` while holding the credential lock. `assertOwner` throws once another process has taken
   * the lock over, which happens when this one was paused past {@link LOCK_STALE_MS}, so a write made
   * from an older read never lands on top of the newer owner's.
   */
  async #withLock<T>(run: (assertOwner: () => Promise<void>) => Promise<T>): Promise<T> {
    const lock = path.join(this.home, 'credentials.lock')
    const ownerFile = path.join(lock, 'owner')
    await mkdir(this.home, { recursive: true, mode: 0o700 })
    while (!(await tryLock(lock))) await sleep(LOCK_RETRY_MS)
    const owner = randomUUID()
    await writeFile(ownerFile, owner)
    const owns = async () => {
      try {
        return (await readFile(ownerFile, 'utf8')) === owner
      } catch {
        return false
      }
    }
    // A keychain prompt can keep the owner waiting past LOCK_STALE_MS, so it keeps the lock fresh.
    const renew = setInterval(() => void touch(lock), LOCK_STALE_MS / 2)
    renew.unref()
    try {
      return await run(async () => {
        if (!(await owns())) throw new Error('Another kubb process took over the Studio credentials while this one was paused. Run the command again.')
      })
    } finally {
      clearInterval(renew)
      // shortcut: the check and the removal are two steps, so a takeover between them is still possible; use an OS file lock if that window matters.
      if (await owns()) await rm(lock, { recursive: true, force: true }).catch(() => undefined)
    }
  }
}

/**
 * Replaces every secret in `text` with `[redacted]`.
 * `util.inspect` escapes a PEM key's line endings and splits it into `+`-joined lines, so the escaped
 * form and each long line of a secret are replaced too.
 */
export function redactSecrets(text: string, secrets: ReadonlyArray<string | undefined>): string {
  let redacted = text
  for (const secret of secrets) {
    if (!secret) continue
    for (const piece of [secret, JSON.stringify(secret).slice(1, -1), ...secret.split(/\r?\n/).filter((part) => part.length >= 16)]) {
      redacted = redacted.replaceAll(piece, '[redacted]')
    }
  }
  return redacted
}
