import { isCIEnvironment } from '@internals/utils'
import { kubbStorage } from '@kubb/core'
import { isValid } from 'verkit'
import { cliHarness } from './harness.ts'

/** NPM registry endpoint used to check for @kubb/cli updates. */
const KUBB_NPM_PACKAGE_URL = 'https://registry.npmjs.org/@kubb/cli/latest' as const

/** Upper bound in milliseconds for the npm update check, so a slow registry never stalls a run. */
const UPDATE_CHECK_TIMEOUT_MS = 3_000

/** How long a stored registry answer stays fresh. */
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1_000

const STORE_KEY = 'update-check.json'

type StoredCheck = {
  /** `undefined` after an attempt that got no answer, so an offline machine waits for the registry once per interval. */
  version?: string
  checkedAt: number
}

function isStoredCheck(value: unknown): value is StoredCheck {
  const check = value as Partial<StoredCheck> | null
  const version = check?.version
  return (version === undefined || (typeof version === 'string' && isValid(version))) && typeof check?.checkedAt === 'number'
}

// A timestamp in the future, from a clock set back, counts as stale so it cannot hide updates.
function isFresh(checkedAt: number): boolean {
  const age = Date.now() - checkedAt
  return age >= 0 && age < UPDATE_CHECK_INTERVAL_MS
}

/** The latest published version, `undefined` when the registry does not answer in time or `signal` aborts. Never rejects. */
async function fetchLatestVersion(signal: AbortSignal, timeoutMs: number): Promise<string | undefined> {
  try {
    const res = await cliHarness().fetch(KUBB_NPM_PACKAGE_URL, { signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) })
    if (!res.ok) return undefined
    const data = (await res.json()) as { version?: unknown }
    return typeof data.version === 'string' && isValid(data.version) ? data.version : undefined
  } catch {
    return undefined
  }
}

export type LatestVersionOptions = {
  /**
   * Skip the stored answer and the CI check, for `kubb self-update`.
   * @default false
   */
  fresh?: boolean
  /**
   * How long the registry may take to answer.
   * @default {@link UPDATE_CHECK_TIMEOUT_MS}
   */
  timeoutMs?: number
}

/**
 * The latest published `@kubb/cli` version for the update notice. Skipped in CI unless `fresh` is set. Asks npm at most
 * once per {@link UPDATE_CHECK_INTERVAL_MS}, also when it gets no answer, and keeps the result in `~/.kubb/cache`
 * (or `KUBB_HOME`). Resolves `undefined` when there is nothing to show. Never rejects.
 */
export async function getLatestVersion(
  signal: AbortSignal,
  { fresh = false, timeoutMs = UPDATE_CHECK_TIMEOUT_MS }: LatestVersionOptions = {},
): Promise<string | undefined> {
  if (isCIEnvironment() && !fresh) return undefined

  const storage = (() => {
    try {
      return kubbStorage({ base: 'cache' })
    } catch {
      return undefined
    }
  })()
  const stored = fresh ? null : await storage?.getItem(STORE_KEY).catch(() => null)
  if (isStoredCheck(stored) && isFresh(stored.checkedAt)) return stored.version

  // The caller may abort while the cache is read, and a request after that is wasted.
  if (signal.aborted) return undefined
  // Recorded before the request, since a caller that stops waiting aborts it and a write after that may never happen.
  // The last known version stays, so a cut-off request does not hide a known update.
  if (!fresh) await storage?.setItem(STORE_KEY, { version: isStoredCheck(stored) ? stored.version : undefined, checkedAt: Date.now() }).catch(() => undefined)
  const latest = await fetchLatestVersion(signal, timeoutMs)
  if (latest) await storage?.setItem(STORE_KEY, { version: latest, checkedAt: Date.now() }).catch(() => undefined)
  return latest
}
