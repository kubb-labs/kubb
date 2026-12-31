import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { resolveKubbDir } from '@internals/shared/cli'
import { isCIEnvironment } from '@internals/utils'
import { isValid } from 'verkit'

/** NPM registry endpoint used to check for @kubb/cli updates. */
const KUBB_NPM_PACKAGE_URL = 'https://registry.npmjs.org/@kubb/cli/latest' as const

/** Upper bound in milliseconds for the npm update check, so a slow registry never stalls a run. */
const UPDATE_CHECK_TIMEOUT_MS = 3_000

/** How long a stored registry answer stays fresh. */
export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1_000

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

const getStorePath = () => path.join(resolveKubbDir('cache'), 'update-check.json')

/** The stored answer. `undefined` when the file is missing or unreadable. */
async function readStoredCheck(): Promise<StoredCheck | undefined> {
  try {
    const stored: unknown = JSON.parse(await readFile(getStorePath(), 'utf8'))
    return isStoredCheck(stored) ? stored : undefined
  } catch {
    return undefined
  }
}

async function storeCheck(version: string | undefined): Promise<void> {
  try {
    await writeFile(getStorePath(), JSON.stringify({ version, checkedAt: Date.now() }))
  } catch {
    // Without the file, the next run asks the registry again.
  }
}

// A timestamp in the future, from a clock set back, counts as stale so it cannot hide updates.
function isFresh(checkedAt: number): boolean {
  const age = Date.now() - checkedAt
  return age >= 0 && age < UPDATE_CHECK_INTERVAL_MS
}

/** The latest published version, `undefined` when the registry does not answer in time or `signal` aborts. Never rejects. */
async function fetchLatestVersion(signal: AbortSignal): Promise<string | undefined> {
  try {
    const res = await fetch(KUBB_NPM_PACKAGE_URL, { signal: AbortSignal.any([signal, AbortSignal.timeout(UPDATE_CHECK_TIMEOUT_MS)]) })
    if (!res.ok) return undefined
    const data = (await res.json()) as { version?: unknown }
    return typeof data.version === 'string' && isValid(data.version) ? data.version : undefined
  } catch {
    return undefined
  }
}

/**
 * The latest published `@kubb/cli` version for the update notice. Skipped in CI. Asks npm at most
 * once per {@link UPDATE_CHECK_INTERVAL_MS}, also when it gets no answer, and keeps the result in `~/.kubb/cache`
 * (or `KUBB_HOME`). Resolves `undefined` when there is nothing to show. Never rejects.
 */
export async function getLatestVersion(signal: AbortSignal): Promise<string | undefined> {
  if (isCIEnvironment()) return undefined

  const stored = await readStoredCheck()
  if (stored && isFresh(stored.checkedAt)) return stored.version

  // The caller may abort while the cache is read, and a request after that is wasted.
  if (signal.aborted) return undefined
  // Recorded before the request, since a caller that stops waiting aborts it and a write after that may never happen.
  // The last known version stays, so a cut-off request does not hide a known update.
  await storeCheck(stored?.version)
  const latest = await fetchLatestVersion(signal)
  if (latest) await storeCheck(latest)
  return latest
}
