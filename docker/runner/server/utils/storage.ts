import { randomBytes } from 'node:crypto'
import process from 'node:process'
import { kubbStorage } from '@kubb/core'

/**
 * Where this runner keeps the credentials it paired with and its machine secret: `~/.kubb/cache`
 * (`/home/kubb` in the image, set in the Dockerfile). The Docker volume keeps it across restarts;
 * a runner that loses this folder pairs again from scratch.
 */
const storage = kubbStorage({ base: 'cache' })

export type Credentials = {
  studioUrl: string
  token: string
  /**
   * Absent for a credential written before this field existed.
   */
  runnerSlug?: string
  /**
   * When this token was issued, by pairing or by a refresh. Absent for a credential written before
   * this field existed, which is refreshed at the next boot.
   */
  issuedAt?: string
  /**
   * The runner key made at pairing, which signs the connect challenge and every refresh. Absent for
   * a credential paired before keys existed, which Studio does not ask to sign.
   */
  privateKey?: string
}

/**
 * Reads the stored credentials, or null when there are none for this Studio. A credential is only
 * reused for the instance it was issued by, so repointing `KUBB_STUDIO_URL` pairs again rather than
 * sending one instance's token to another.
 */
export async function readCredentials(studioUrl: string): Promise<Credentials | null> {
  const stored = await storage.getItem<Credentials>('studio-credentials').catch(() => null)

  return typeof stored?.token === 'string' && stored.token !== '' && stored.studioUrl === studioUrl ? stored : null
}

export function writeCredentials(credentials: Credentials): Promise<void> {
  return storage.setItem('studio-credentials', credentials)
}

export function clearCredentials(): Promise<void> {
  return storage.removeItem('studio-credentials')
}

/**
 * The secret pairing identifies this machine by, so pairing again rotates one runner's token instead
 * of creating a second runner. `KUBB_RUNNER_SECRET` wins over a generated one kept on the volume.
 */
export async function getMachineId(): Promise<string> {
  if (process.env.KUBB_RUNNER_SECRET) return process.env.KUBB_RUNNER_SECRET

  const stored = await storage.getItem('machine-secret').catch(() => null)
  if (typeof stored === 'string' && stored.trim()) return stored.trim()

  const secret = randomBytes(32).toString('hex')
  await storage.setItem('machine-secret', secret)
  return secret
}
