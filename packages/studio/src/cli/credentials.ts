import { hash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'
import { findConfigFile, getConfigFolder } from '@internals/shared'
import { resolveKubbDir } from '@internals/shared/cli'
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

/**
 * Absolute path of the stored credential, so callers can name it in output without rebuilding it.
 */
export function getCredentialsPath(): string {
  return path.join(getProjectKubbHome(), CREDENTIALS_FILENAME)
}

export type Credentials = {
  /**
   * The Studio instance this machine paired with. A different `--url` means re-pairing.
   */
  studioUrl: string
  /**
   * Bearer token for this machine. Never logged, never printed.
   */
  token: string
  /**
   * When `token` was issued, as an ISO date.
   */
  issuedAt?: string | undefined
  /** When `token` expires, as an ISO date. Absent for a token with no expiry, which is refreshed daily. */
  expiresAt?: string | undefined
  /** `code` when a one-time pairing code from an MCP client paired this machine, absent for a browser approval. */
  pairedWith?: 'code'
  /** The runner key as a PKCS #8 PEM string, absent for a runner paired without one. */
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
  project?: string
  /**
   * Permissions the user has already granted, keyed by the absolute {@link getProjectRoot} path, so
   * the CLI asks once per project instead of on every run.
   */
  projects?: Record<string, Partial<Record<RunnerPermission, boolean>>>
}

/**
 * Reads the credential file in `home` as it is. Null when it is missing or unreadable.
 */
export async function readCredentialFile(home = getProjectKubbHome()): Promise<Partial<Credentials> | null> {
  try {
    return JSON.parse(await readFile(path.join(home, CREDENTIALS_FILENAME), 'utf8')) as Partial<Credentials> | null
  } catch {
    return null
  }
}

/**
 * Reads the stored credential, or null when this machine has not paired yet or the file is
 * unreadable or corrupt. A bad file is treated as "not paired" so `kubb studio pair` can
 * overwrite it rather than the CLI dying on it.
 */
export async function readCredentials(): Promise<Credentials | null> {
  const stored = (await readCredentialFile()) as Credentials | null
  // A credential saved before the runner rename has no `runnerId`, so the project pairs again.
  if (typeof stored?.token !== 'string' || stored.token === '' || typeof stored.runnerId !== 'string') return null

  return stored
}

/**
 * The Studio this project paired with, so a command can default to it.
 */
export async function readPairedStudioUrl(): Promise<string | undefined> {
  const stored = await readCredentialFile()
  return typeof stored?.studioUrl === 'string' && stored.studioUrl ? stored.studioUrl : undefined
}

/**
 * Writes the credential, with the runner key, into the project folder, which only its owner can open.
 */
export function writeCredentials(credentials: Credentials): Promise<void> {
  return writeFile(getCredentialsPath(), JSON.stringify({ ...credentials, project: getProjectRoot() }))
}

const LOCK_STALE_MS = 10_000
const LOCK_RETRY_MS = 25

async function isStale(lock: string): Promise<boolean> {
  const { mtimeMs } = await stat(lock)
  return Date.now() - mtimeMs > LOCK_STALE_MS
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
 * Applies `update` to the stored credential under a lock that every writer takes, so two processes
 * cannot overwrite each other's change. Returning nothing leaves the file as it is. Resolves what
 * `update` returned.
 */
export function updateCredentials<T extends Credentials | null | undefined>(update: (stored: Credentials | null) => T): Promise<T> {
  return withLock(async (assertOwner) => {
    const next = update(await readCredentials())
    if (next) {
      await assertOwner()
      await writeCredentials(next)
    }
    return next
  })
}

/**
 * Runs `run` while holding the credential lock. `assertOwner` throws once another process has taken
 * the lock over, which happens when this one was paused past {@link LOCK_STALE_MS}, so a write made
 * from an older read never lands on top of the newer owner's.
 */
async function withLock<T>(run: (assertOwner: () => Promise<void>) => Promise<T>): Promise<T> {
  const home = getProjectKubbHome()
  const lock = path.join(home, 'credentials.lock')
  const ownerFile = path.join(lock, 'owner')
  await mkdir(home, { recursive: true, mode: 0o700 })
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
  try {
    return await run(async () => {
      if (!(await owns())) throw new Error('Another kubb process took over the Studio credentials while this one was paused. Run the command again.')
    })
  } finally {
    // shortcut: the check and the removal are two steps, so a takeover between them is still possible; use an OS file lock if that window matters.
    if (await owns()) await rm(lock, { recursive: true, force: true }).catch(() => undefined)
  }
}

/**
 * Forgets the stored credential. Succeeds when there was nothing to forget. Given a `token`, a
 * credential another process stored since, with a different token, is kept.
 */
export function clearCredentials(token?: string): Promise<void> {
  return withLock(async (assertOwner) => {
    if (token && (await readCredentials())?.token !== token) return
    await assertOwner()
    await rm(getCredentialsPath(), { force: true })
  })
}

/**
 * Reads this project's machine secret, creating it on first use. Pairing sends its hash, so pairing
 * the same project again rotates one runner's token instead of creating a second runner. It lives
 * apart from the credential, which {@link clearCredentials} deletes.
 */
export async function getMachineId(): Promise<string> {
  const file = path.join(getProjectKubbHome(), 'machine-secret')
  const stored = await readFile(file, 'utf8').catch(() => '')
  if (stored.trim()) return stored.trim()

  const secret = randomBytes(32).toString('hex')
  await writeFile(file, secret)

  return secret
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
