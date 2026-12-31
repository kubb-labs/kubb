import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

export type Credentials = {
  studioUrl: string
  token: string
  /**
   * Absent for a credential written before this field existed.
   */
  runnerSlug?: string | undefined
  /**
   * When this token was issued, by pairing or by a refresh. Absent for a credential written before
   * this field existed, which is refreshed at the next boot.
   */
  issuedAt?: string | undefined
  /**
   * When this token expires. Absent for a token without an expiry, which is refreshed daily.
   */
  expiresAt?: string | undefined
  /**
   * The runner key made at pairing, which signs the connect challenge and every refresh. Absent for
   * a credential paired before keys existed, which Studio does not ask to sign.
   */
  privateKey?: string | undefined
}

function openPrivateDir(dir: string): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)

  return dir
}

/**
 * Opens `~/.kubb/cache` (or `KUBB_HOME`) for its owner only, since it holds the token. Falls back to
 * a temp folder when a mounted volume is not writable.
 */
function openStorageDir(): string {
  try {
    return openPrivateDir(path.resolve(process.env.KUBB_HOME ?? path.join(homedir(), '.kubb'), 'cache'))
  } catch {
    return openPrivateDir(path.join(tmpdir(), 'kubb-runner'))
  }
}

/**
 * Keeps the credentials this runner paired with and its machine secret in `~/.kubb/cache`
 * (`/home/kubb` in the image, set in the Dockerfile). The Docker volume keeps the folder across
 * restarts. A runner that loses it pairs again from scratch.
 */
/** Reads stored credentials field by field. Null without a `studioUrl` and a `token`. A field of the wrong type is left out. */
function toCredentials(value: unknown): Credentials | null {
  if (typeof value !== 'object' || value === null) return null
  const read = (key: keyof Credentials): string | undefined => {
    const field: unknown = Reflect.get(value, key)
    return typeof field === 'string' ? field : undefined
  }
  const studioUrl = read('studioUrl')
  const token = read('token')
  if (!studioUrl || !token) return null
  const optional = (['runnerSlug', 'issuedAt', 'expiresAt', 'privateKey'] as const).flatMap((key) => {
    const field = read(key)
    return field === undefined ? [] : [[key, field] as const]
  })

  return { studioUrl, token, ...Object.fromEntries(optional) }
}

class CredentialStore {
  readonly #dir = openStorageDir()
  readonly #credentialsPath = path.join(this.#dir, 'studio-credentials')
  readonly #secretPath = path.join(this.#dir, 'machine-secret')

  /**
   * Reads the stored credentials, or null when there are none for this Studio. A credential is only
   * reused for the instance it was issued by, so repointing `KUBB_STUDIO_URL` pairs again rather than
   * sending one instance's token to another.
   */
  async read(studioUrl: string): Promise<Credentials | null> {
    const stored = await readFile(this.#credentialsPath, 'utf8')
      .then((json) => toCredentials(JSON.parse(json)))
      .catch(() => null)

    return stored?.studioUrl === studioUrl ? stored : null
  }

  write(credentials: Credentials): Promise<void> {
    return writeFile(this.#credentialsPath, JSON.stringify(credentials))
  }

  clear(): Promise<void> {
    return rm(this.#credentialsPath, { force: true })
  }

  /**
   * The secret pairing identifies this machine by, so pairing again rotates one runner's token instead
   * of creating a second runner. `KUBB_RUNNER_SECRET` wins over a generated one kept on the volume.
   */
  async getMachineId(): Promise<string> {
    if (process.env.KUBB_RUNNER_SECRET) return process.env.KUBB_RUNNER_SECRET

    const stored = await readFile(this.#secretPath, 'utf8').catch(() => '')
    if (stored.trim()) return stored.trim()

    const secret = randomBytes(32).toString('hex')
    await writeFile(this.#secretPath, secret)

    return secret
  }
}

export type { CredentialStore }

export function createCredentialStore(): CredentialStore {
  return new CredentialStore()
}
