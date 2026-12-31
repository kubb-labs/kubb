import { type BuildUploadMetadata, isPlainObject, type PublishedBuild } from '@internals/shared'
import { retryAfterMs, wait } from '@internals/utils'
import { Diagnostics } from '@kubb/core'
import { ofetch } from 'ofetch'

const UPLOAD_TIMEOUT_MS = 120_000
// How long Studio gets to store a build it accepted with a 202, so a CI job never waits on it forever.
const STORE_TIMEOUT_MS = 5 * 60_000
const POLL_TIMEOUT_MS = 30_000
const POLL_INTERVAL_MS = 2_000
const MIN_POLL_INTERVAL_MS = 1_000
const MAX_POLL_INTERVAL_MS = 30_000

export type UploadOptions = {
  /** Studio's builds route, such as `https://api.kubb.studio/v1/builds`. */
  url: URL
  /** Organization CI API key, sent as `x-api-key`. */
  apiKey: string
  metadata: BuildUploadMetadata
  /** The gzipped package tarball. */
  tarball: Buffer
  signal?: AbortSignal | undefined
}

/**
 * Publishes a packed build to Studio's builds route in one request. When Studio stores the build in the background,
 * this also waits until it is stored, for five minutes at most.
 */
export async function upload({ url, apiKey, metadata, tarball, signal }: UploadOptions): Promise<PublishedBuild> {
  const body = new FormData()
  body.set('metadata', JSON.stringify(metadata))
  body.set('tarball', new Blob([new Uint8Array(tarball)], { type: 'application/gzip' }), 'build.tgz')

  const { published, status, headers } = await send({ url, apiKey, body, signal })

  // A Studio that stores the build in the request answers 201.
  if (status === 202) {
    const statusUrl = new URL(`${url.pathname}/${encodeURIComponent(published.id)}`, url)
    await waitForStoredBuild({ url: statusUrl, apiKey, delay: pollDelay(headers), signal })
  }

  return published
}

/** The wait a `Retry-After` header in seconds asks for, kept between one and 30 seconds. Two seconds without one. */
function pollDelay(headers: Headers): number {
  const ms = retryAfterMs(headers)
  if (ms === undefined) return POLL_INTERVAL_MS

  return Math.min(Math.max(ms, MIN_POLL_INTERVAL_MS), MAX_POLL_INTERVAL_MS)
}

/**
 * Polls `GET /v1/builds/{id}` for a build Studio accepted with a 202 until Studio has stored it. Throws when Studio
 * answers anything but 200 or 202, such as 409 for a failed run, and when the build is not stored within five minutes.
 */
async function waitForStoredBuild({
  url,
  apiKey,
  delay,
  signal,
}: {
  url: URL
  apiKey: string
  delay: number
  signal?: AbortSignal | undefined
}): Promise<void> {
  const deadline = Date.now() + STORE_TIMEOUT_MS

  // The last poll starts a second before the deadline, so a build stored just before it still counts.
  for (let next = delay, left = STORE_TIMEOUT_MS; left > MIN_POLL_INTERVAL_MS; left = deadline - Date.now()) {
    signal?.throwIfAborted()
    await wait({ ms: Math.min(next, left - MIN_POLL_INTERVAL_MS), signal })

    // No request runs past the deadline.
    const timeout = AbortSignal.timeout(Math.min(POLL_TIMEOUT_MS, deadline - Date.now()))
    // A redirect would forward the CI key to wherever it points.
    const response = await fetch(url, { headers: { 'x-api-key': apiKey }, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
    if (response.status === 200) {
      // Only the status matters, not the body.
      await response.body?.cancel()

      return
    }

    if (response.status !== 202) {
      const data: unknown = await response.json().catch(() => undefined)
      const message = isPlainObject(data) && typeof data.message === 'string' ? `: ${data.message}` : ''
      throw new Diagnostics.Error({
        code: Diagnostics.code.inputRequestFailed,
        severity: 'error',
        message: `Kubb Studio did not store the build (status ${response.status})${message}`,
        help: 'Try again later.',
      })
    }

    await response.body?.cancel()
    next = pollDelay(response.headers)
  }

  throw new Diagnostics.Error({
    code: Diagnostics.code.inputRequestFailed,
    severity: 'error',
    message: `Kubb Studio did not store the build within ${STORE_TIMEOUT_MS / 60_000} minutes`,
    help: 'Try again later.',
  })
}

/** Sends the build. With `prefer: respond-async`, Studio may store it in the background and confirm with a 202. */
async function send({
  url,
  apiKey,
  body,
  signal,
}: {
  url: URL
  apiKey: string
  body: FormData
  signal?: AbortSignal | undefined
}): Promise<{ published: PublishedBuild; status: number; headers: Headers }> {
  const timeout = AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
  // A redirect would forward the CI key and tarball to wherever it points.
  const { ok, status, headers, _data } = await ofetch.raw<{ build?: unknown; message?: unknown; data?: unknown }>(url.href, {
    method: 'POST',
    headers: { 'x-api-key': apiKey, prefer: 'respond-async' },
    body,
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    ignoreResponseError: true,
  })

  if (!ok) {
    // The body crosses the network, so a field of another type counts as left out.
    const message = typeof _data?.message === 'string' ? _data.message : ''
    const upgradeUrl = isPlainObject(_data?.data) ? _data.data.upgradeUrl : undefined
    const upgrade = typeof upgradeUrl === 'string' && upgradeUrl ? ` Upgrade at ${upgradeUrl}.` : ''
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequestFailed,
      severity: 'error',
      message: `Kubb Studio refused the build (status ${status})${message ? `: ${message.replace(/[.!?]$/, '')}` : ''}.${upgrade}`,
      help: helpFor({ status, message }),
    })
  }

  const build = toPublishedBuild(_data?.build)
  if (!build) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequestFailed,
      severity: 'error',
      message: `Kubb Studio returned no build (status ${status})`,
      help: 'Try again later.',
    })
  }

  return { published: build, status, headers }
}

/**
 * What to do about a refused build. Studio sends no error code, so a 400 or 409 gets version help only when its message
 * is about the version. Other ones, such as a CI runner of another project, already say what to do.
 */
function helpFor({ status, message }: { status: number; message: string }): string | undefined {
  if (status === 401 || status === 403) return 'Check KUBB_TOKEN and the project it builds.'
  if (status !== 400 && status !== 409) return 'Check your plan, then try again.'

  return /\bversion\b/i.test(message) ? 'Pass another --package-version or --bump, or leave both out for the next version.' : undefined
}

function isStringArray(value: unknown): value is Array<string> {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

/** A copy of a JSON object without the members that hold `null`, which Studio may send for an optional field it has no value for. */
function withoutNulls(value: Record<string, unknown>, keys: ReadonlyArray<string>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([key, entry]) => !(keys.includes(key) && entry === null)))
}

const OPTIONAL_BUILD_KEYS = ['webUrl', 'number', 'kept', 'changes', 'branchChanges']
const OPTIONAL_BASE_KEYS = ['commit', 'number']

/** The comparison as Studio sent it, with the empty optional members of its `base` left out. `undefined` when it is malformed. */
function toChanges(value: unknown): Record<string, unknown> | undefined {
  if (!isPlainObject(value) || !isStringArray(value.added) || !isStringArray(value.modified) || !isStringArray(value.deleted)) return undefined
  // `base` is `null` when there is no build to compare with, so that `null` is kept.
  if (value.base === null) return value

  return isPlainObject(value.base) ? { ...value, base: withoutNulls(value.base, OPTIONAL_BASE_KEYS) } : undefined
}

/**
 * The build in Studio's answer, or `undefined` when it lacks a field `kubb studio build` prints, so a malformed answer
 * fails here and not while printing. An optional field Studio sent as `null` is left out.
 */
function toPublishedBuild(value: unknown): PublishedBuild | undefined {
  if (!isPlainObject(value) || !isPlainObject(value.runner)) return undefined
  if (!isStringArray([value.id, value.url, value.buildIdUrl, value.expiresAt, value.runner.id])) return undefined
  const { changes: sentChanges, branchChanges: sentBranchChanges, ...build } = withoutNulls(value, OPTIONAL_BUILD_KEYS)
  if (build.webUrl !== undefined && typeof build.webUrl !== 'string') return undefined
  const changes = sentChanges === undefined ? undefined : toChanges(sentChanges)
  const branchChanges = sentBranchChanges === undefined ? undefined : toChanges(sentBranchChanges)
  if ((sentChanges !== undefined && !changes) || (sentBranchChanges !== undefined && !branchChanges)) return undefined

  // The fields checked above are the ones printed. The rest are passed on as Studio sent them.
  return { ...build, ...(changes && { changes }), ...(branchChanges && { branchChanges }) } as unknown as PublishedBuild
}
