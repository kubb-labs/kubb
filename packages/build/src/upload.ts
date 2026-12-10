import { type BuildPublishedReport, type BuildUploadMetadata, isPlainObject, type PublishedBuild } from '@internals/shared'
import { wait } from '@internals/utils'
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
  signal?: AbortSignal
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
  const retryAfter = headers.get('retry-after')?.trim()
  if (!retryAfter || !/^\d+$/.test(retryAfter)) return POLL_INTERVAL_MS

  return Math.min(Math.max(Number(retryAfter) * 1000, MIN_POLL_INTERVAL_MS), MAX_POLL_INTERVAL_MS)
}

/**
 * Polls `GET /v1/builds/{id}` for a build Studio accepted with a 202 until Studio has stored it. Throws when Studio
 * answers anything but 200 or 202, such as 409 for a failed run, and when the build is not stored within five minutes.
 */
async function waitForStoredBuild({ url, apiKey, delay, signal }: { url: URL; apiKey: string; delay: number; signal?: AbortSignal }): Promise<void> {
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

/**
 * Reserves the next version for a build CI publishes itself, from Studio's `POST /v1/builds/reserve`. The build it
 * answers is `storing` until {@link report} ends it, and names the `name` and `version` to pack.
 */
export async function reserve({ url, apiKey, metadata, signal }: Omit<UploadOptions, 'tarball'>): Promise<PublishedBuild> {
  const { published } = await send({ url: new URL(`${url.pathname}/reserve`, url), apiKey, body: JSON.stringify(metadata), signal })

  return published
}

/** Reports what CI published for a build it reserved, to Studio's `POST /v1/builds/{id}/published`, and resolves with the stored build. */
export async function report({
  url,
  apiKey,
  id,
  published,
  signal,
}: {
  url: URL
  apiKey: string
  id: string
  published: BuildPublishedReport
  signal?: AbortSignal
}): Promise<PublishedBuild> {
  const target = new URL(`${url.pathname}/${encodeURIComponent(id)}/published`, url)
  const { published: build } = await send({ url: target, apiKey, body: JSON.stringify(published), signal })

  return build
}

/**
 * Sends a request to Studio's builds routes: a multipart upload, or a JSON body. An upload asks with
 * `prefer: respond-async`, so Studio may store it in the background and confirm with a 202.
 */
async function send({
  url,
  apiKey,
  body,
  signal,
}: {
  url: URL
  apiKey: string
  body: FormData | string
  signal?: AbortSignal
}): Promise<{ published: PublishedBuild; status: number; headers: Headers }> {
  const timeout = AbortSignal.timeout(UPLOAD_TIMEOUT_MS)
  const contentHeaders: Record<string, string> = typeof body === 'string' ? { 'content-type': 'application/json' } : { prefer: 'respond-async' }
  // A redirect would forward the CI key and tarball to wherever it points.
  const { ok, status, headers, _data } = await ofetch.raw<{ build?: PublishedBuild; message?: string; data?: { upgradeUrl?: string } }>(url.href, {
    method: 'POST',
    headers: { 'x-api-key': apiKey, ...contentHeaders },
    body,
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    ignoreResponseError: true,
  })

  if (!ok) {
    const upgrade = _data?.data?.upgradeUrl ? ` Upgrade at ${_data.data.upgradeUrl}.` : ''
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequestFailed,
      severity: 'error',
      message: `Kubb Studio refused the build (status ${status})${_data?.message ? `: ${_data.message.replace(/[.!?]$/, '')}` : ''}.${upgrade}`,
      help: helpFor({ status, message: _data?.message }),
    })
  }

  const build: unknown = _data?.build
  if (!isPublishedBuild(build))
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequestFailed,
      severity: 'error',
      message: `Kubb Studio returned no build (status ${status})`,
      help: 'Try again later.',
    })

  return { published: build, status, headers }
}

/**
 * What to do about a refused build. Studio sends no error code, so a 400 or 409 gets version help only when its message
 * is about the version. Other ones, such as a CI runner of another project, already say what to do.
 */
function helpFor({ status, message = '' }: { status: number; message?: string }): string | undefined {
  if (status === 401 || status === 403) return 'Check KUBB_TOKEN and the project it builds.'
  if (status !== 400 && status !== 409) return 'Check your plan, then try again.'

  return /\bversion\b/i.test(message) ? 'Pass another --package-version or --bump, or leave both out for the next version.' : undefined
}

function isStringArray(value: unknown): value is Array<string> {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isOptionalChanges(value: unknown): boolean {
  if (value === undefined) return true

  return (
    isPlainObject(value) &&
    (value.base === null || isPlainObject(value.base)) &&
    isStringArray(value.added) &&
    isStringArray(value.modified) &&
    isStringArray(value.deleted)
  )
}

// Checks the fields `kubb studio build` prints, so a malformed answer fails here and not while printing.
function isPublishedBuild(value: unknown): value is PublishedBuild {
  if (!isPlainObject(value) || !isPlainObject(value.runner)) return false
  if (!isStringArray([value.id, value.url, value.buildIdUrl, value.expiresAt, value.runner.id])) return false
  if (value.webUrl !== undefined && typeof value.webUrl !== 'string') return false
  if (value.publishedUrl != null && (typeof value.publishedUrl !== 'string' || !value.publishedUrl)) return false

  return isOptionalChanges(value.changes) && isOptionalChanges(value.branchChanges)
}
