import { hash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'
import { findConfigFile, getConfigFolder } from '@internals/shared'
import { exists } from '@internals/utils'
import { kubbStorage, resolveKubbDir } from '@kubb/core'
import type { AgentPermission } from '@kubb/studio/protocol'

/**
 * The folder that identifies a Studio project: the folder of the Kubb config that `findConfigFile`
 * finds from `cwd`, walking up like `kubb generate` does. Falls back to `cwd` when there is no config.
 * Every subfolder of a project so shares one pairing, machine secret, and background worker.
 */
export function getProjectRoot(cwd = process.cwd()): string {
  const file = findConfigFile(cwd)
  return file ? getConfigFolder(file) : path.resolve(cwd)
}

const projectBase = (project = getProjectRoot()) => path.join('projects', hash('sha256', project))

/**
 * Root for the credential and machine identity of the current project, inside `KUBB_HOME`.
 *
 * Studio agents are project connections, so two projects on one machine must not share the same
 * persisted token or machine secret.
 */
export function getProjectKubbHome(project = getProjectRoot()): string {
  return resolveKubbDir(projectBase(project))
}

const projectStorage = () => kubbStorage({ base: projectBase() })

const keychainService = 'kubb-studio'

/**
 * Moves what an older CLI stored under the working directory's folder into the project root's
 * folder, with its keychain item and saved permissions, so a project first paired from a subfolder
 * keeps its agent. Each studio command and the worker call it once, before they read the project
 * folder. A root folder that already holds a credential or a machine secret is a paired project and
 * is never touched, so a second call does nothing. An empty one, which a status or stop call creates,
 * does not count.
 */
export async function migrateLegacyProjectHome(): Promise<void> {
  // Joined by hand: `getProjectKubbHome` creates the folder.
  const projects = resolveKubbDir('projects')
  const cwd = path.resolve(process.cwd())
  const root = getProjectRoot()
  const legacy = path.join(projects, hash('sha256', cwd))
  const current = path.join(projects, hash('sha256', root))
  // A migration that another folder's run started is finished first, from any folder in the project.
  const pending = await readMarker(current)
  if (pending && pending.legacy !== legacy) await moveProjectHome({ ...pending, current, root })
  if (legacy !== current) await moveProjectHome({ legacy, current, cwd, root })
}

const IDENTITY_FILES = ['credentials.json', 'machine-secret']
// Names the legacy folder a migration started from, so a later run can finish a partial one.
const MIGRATION_MARKER = 'migrated-from'
const LOCK_NAME = 'credentials.lock'

type MigrationMarker = { legacy: string; cwd: string }

async function readMarker(current: string): Promise<MigrationMarker | undefined> {
  const text = await readFile(path.join(current, MIGRATION_MARKER), 'utf8').catch(() => undefined)
  if (!text) return undefined
  try {
    const marker = JSON.parse(text) as Partial<MigrationMarker>
    return typeof marker.legacy === 'string' && typeof marker.cwd === 'string' ? { legacy: marker.legacy, cwd: marker.cwd } : undefined
  } catch {
    return undefined
  }
}

async function moveProjectHome({ legacy, current, cwd, root }: { legacy: string; current: string; cwd: string; root: string }): Promise<void> {
  if (!(await exists(legacy))) return
  await withLock(async (assertOwner) => {
    const resuming = (await readMarker(current))?.legacy === legacy
    const paired = async (dir: string) => (await Promise.all(IDENTITY_FILES.map((name) => exists(path.join(dir, name))))).some(Boolean)
    // Checked again under the lock, since another process may have moved the folder meanwhile.
    if (!resuming && ((await paired(current)) || !(await paired(legacy)))) return
    // Each step checks ownership first, so a run paused past the stale age never moves files under a newer owner.
    await assertOwner()
    await writeFile(path.join(current, MIGRATION_MARKER), JSON.stringify({ legacy, cwd }), { mode: 0o600 })
    await moveEntries({ from: legacy, to: current, assertOwner })
    await assertOwner()
    await rekeyPermissions({ file: path.join(current, CREDENTIALS_FILENAME), from: cwd, to: root })
    await assertOwner()
    if (!(await moveKey({ from: legacy, to: current }))) return
    await assertOwner()
    await rm(legacy, { recursive: true, force: true })
    await rm(path.join(current, MIGRATION_MARKER), { force: true })
  })
}

// Entry by entry, so an empty root folder made by an earlier status or stop call does not block the move. A failed
// read or move throws, which keeps the legacy folder and the marker for the next run.
async function moveEntries({ from, to, assertOwner }: { from: string; to: string; assertOwner: () => Promise<void> }): Promise<void> {
  for (const name of await readdir(from)) {
    if (name === LOCK_NAME) continue
    await assertOwner()
    await rename(path.join(from, name), path.join(to, name))
  }
}

// The keychain account is the folder path, so the agent key moves with the folder. Resolves `false` when
// the key could not be stored under the new account yet, so a later run tries again.
async function moveKey({ from, to }: { from: string; to: string }): Promise<boolean> {
  // Without a usable keychain the move is done only when the credential file itself holds the key.
  const fileHoldsKey = () => fileHasPrivateKey(path.join(to, CREDENTIALS_FILENAME))
  const keyring = await import('@napi-rs/keyring').catch(() => null)
  if (!keyring) return fileHoldsKey()
  const options = { linux: { store: 'secret-service' } } as const
  const source = new keyring.AsyncEntry(keychainService, from, options)
  const read = await source.getPassword().then(
    (key) => ({ key }),
    () => null,
  )
  if (!read) return fileHoldsKey()
  const { key } = read
  if (!key) return true
  const target = new keyring.AsyncEntry(keychainService, to, options)
  const stored = await target
    .setPassword(key)
    .then(() => target.getPassword())
    .catch(() => null)
  if (stored !== key) return false
  await source.deletePassword().catch(() => undefined)
  return true
}

async function fileHasPrivateKey(file: string): Promise<boolean> {
  try {
    return Boolean((JSON.parse(await readFile(file, 'utf8')) as Partial<Credentials>).privateKey)
  } catch {
    return false
  }
}

async function rekeyPermissions({ file, from, to }: { file: string; from: string; to: string }): Promise<void> {
  try {
    const stored = JSON.parse(await readFile(file, 'utf8')) as Partial<Credentials>
    const legacy = stored.projects?.[from]
    if (!legacy || stored.projects?.[to]) return
    await writeFile(file, JSON.stringify({ ...stored, projects: { ...stored.projects, [to]: legacy } }), { mode: 0o600 })
  } catch {
    // No credential, or an unreadable one, has no permissions to move.
  }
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
  issuedAt?: string
  /** When `token` expires, as an ISO date. Absent for a token with no expiry, which is refreshed daily. */
  expiresAt?: string
  /** `code` when a one-time pairing code from an MCP client paired this machine, absent for a browser approval. */
  pairedWith?: 'code'
  /**
   * The agent key as a PKCS #8 PEM string, absent for an agent paired without one. Kept in the
   * system keychain where there is one, and in the credential file otherwise.
   */
  privateKey?: string
  agentId: string
  agentSlug: string
  /**
   * The organization that approved the pairing, absent when Studio sends none.
   */
  organizationSlug?: string
  /**
   * Permissions the user has already granted, keyed by the absolute {@link getProjectRoot} path, so
   * the CLI asks once per project instead of on every run.
   */
  projects?: Record<string, Partial<Record<AgentPermission, boolean>>>
}

/**
 * Reads the stored credential, or null when this machine has not paired yet or the file is
 * unreadable or corrupt. A bad file is treated as "not paired" so `kubb studio login` can
 * overwrite it rather than the CLI dying on it.
 */
export async function readCredentials(): Promise<Credentials | null> {
  const stored = await projectStorage()
    .getItem<Credentials>(CREDENTIALS_FILENAME)
    .catch(() => null)
  if (typeof stored?.token !== 'string' || stored.token === '') return null
  if (stored.privateKey) return stored

  const privateKey = await keychainEntry()
    .then((entry) => entry?.getPassword())
    .catch(() => null)

  return privateKey ? { ...stored, privateKey } : stored
}

/**
 * The Studio this project paired with, read without the keychain, so a command can default to it.
 */
export async function readPairedStudioUrl(): Promise<string | undefined> {
  const stored = await projectStorage()
    .getItem<Partial<Credentials>>(CREDENTIALS_FILENAME)
    .catch(() => null)
  return typeof stored?.studioUrl === 'string' && stored.studioUrl ? stored.studioUrl : undefined
}

/**
 * Writes the credential into the project folder, which only its owner can open. The agent key goes
 * to the system keychain instead when one accepts it, so a copy of the folder does not carry it.
 */
export async function writeCredentials(credentials: Credentials): Promise<void> {
  await writeCredentialFile(credentials, await storeKey(credentials.privateKey))
}

/**
 * Saves the agent key in the keychain. Resolves `false` when there is no key or no keychain takes it,
 * so the key has to go into the credential file.
 */
function storeKey(privateKey: string | undefined): Promise<boolean> {
  if (privateKey === undefined) return Promise.resolve(false)
  return keychainEntry()
    .then(async (entry) => {
      await entry?.setPassword(privateKey)
      return entry !== null
    })
    .catch(() => false)
}

function writeCredentialFile({ privateKey, ...credentials }: Credentials, inKeychain: boolean): Promise<void> {
  return projectStorage().setItem(CREDENTIALS_FILENAME, inKeychain ? credentials : { ...credentials, privateKey })
}

/**
 * The keychain item for this project: macOS Keychain, Windows Credential Manager, or Secret Service
 * on Linux. Null when the native binding is missing for this platform.
 */
async function keychainEntry() {
  const keyring = await import('@napi-rs/keyring').catch(() => null)

  // Without Secret Service, Linux would fall back to the kernel keyring, which a reboot empties.
  return keyring ? new keyring.AsyncEntry(keychainService, getProjectKubbHome(), { linux: { store: 'secret-service' } }) : null
}

const LOCK_STALE_MS = 10_000
const LOCK_RETRY_MS = 25

/**
 * Takes the lock and resolves `true`, or resolves `false` while another process holds it. A lock
 * older than {@link LOCK_STALE_MS} was left by a process that died, and is cleared for the next try.
 */
async function tryLock(lock: string): Promise<boolean> {
  const taken = await mkdir(lock).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error
      return false
    },
  )
  if (taken) return true

  const isStale = (dir: string) => stat(dir).then(({ mtimeMs }) => Date.now() - mtimeMs > LOCK_STALE_MS)
  if (!(await isStale(lock).catch(() => false))) return false
  // Moving the lock aside is atomic: one contender takes it, and the others find it gone.
  const aside = `${lock}.${randomUUID()}`
  if (
    !(await rename(lock, aside).then(
      () => true,
      () => false,
    ))
  )
    return false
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
      const inKeychain = await storeKey(next.privateKey)
      // The keychain can keep this process waiting on a prompt, so ownership is checked again right before the file write.
      await assertOwner()
      await writeCredentialFile(next, inKeychain)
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
  const lock = path.join(home, LOCK_NAME)
  const ownerFile = path.join(lock, 'owner')
  await mkdir(home, { recursive: true, mode: 0o700 })
  while (!(await tryLock(lock))) await sleep(LOCK_RETRY_MS)
  const owner = randomUUID()
  await writeFile(ownerFile, owner)
  const owns = () =>
    readFile(ownerFile, 'utf8').then(
      (stored) => stored === owner,
      () => false,
    )
  // A keychain prompt can keep the owner waiting past LOCK_STALE_MS, so it keeps the lock fresh.
  const renew = setInterval(() => {
    const now = new Date()
    void utimes(lock, now, now).catch(() => undefined)
  }, LOCK_STALE_MS / 2)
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

/**
 * Forgets the stored credential. Succeeds when there was nothing to forget. Given a `token`, a
 * credential another process stored since, with a different token, is kept.
 */
export function clearCredentials(token?: string): Promise<void> {
  return withLock(async (assertOwner) => {
    if (token && (await readCredentials())?.token !== token) return
    await assertOwner()
    await projectStorage().removeItem(CREDENTIALS_FILENAME)
    await keychainEntry()
      .then((entry) => entry?.deletePassword())
      .catch(() => undefined)
  })
}

/**
 * Reads this project's machine secret, creating it on first use. Pairing sends its hash, so pairing
 * the same project again rotates one agent's token instead of creating a second agent. It lives
 * apart from the credential, which {@link clearCredentials} deletes.
 */
export async function getMachineId(): Promise<string> {
  const storage = projectStorage()
  const stored = await storage.getItem('machine-secret').catch(() => null)
  if (typeof stored === 'string' && stored.trim()) return stored.trim()

  const secret = randomBytes(32).toString('hex')
  await storage.setItem('machine-secret', secret)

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
