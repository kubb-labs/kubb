import { defaultStudioUrl, isPlainObject, publicApiUrl } from '@internals/shared'
import { describeFetchFailure, retryAfterMs, wait } from '@internals/utils'
import { Diagnostics } from '@kubb/core'
import { ofetch } from 'ofetch'

const PUSH_TIMEOUT_MS = 60_000
/** How long a push keeps retrying a busy runner. */
const BUSY_TIMEOUT_MS = 5 * 60_000
const DEFAULT_RETRY_MS = 2_000

/**
 * The run Studio queued for a push. `queuePosition` is set while a managed runner has it waiting.
 */
export type PushedRun = {
  id: string
  status: string
  queuePosition?: number
  runner?: { id: string; slug?: string; type?: string }
}

const isString = (value: unknown): value is string => typeof value === 'string'

export type PushInputOptions = {
  /**
   * Base URL of the Studio instance.
   *
   * @default 'https://kubb.studio'
   */
  studioUrl?: string | undefined
  /**
   * Organization `api` key that holds `runner:push`.
   */
  apiKey: string
  /**
   * The connected runner that saves the spec and generates from it, by its ID or its slug such as `perky-rules-tease`.
   */
  runner: string
  /**
   * The OpenAPI document, as JSON or YAML text.
   */
  input: string
  /**
   * The `defineConfig(...)` entry to change and run, by its `name` or its index. The first one when omitted.
   */
  entry?: string | number | undefined
  signal?: AbortSignal | undefined
}

/** The run in Studio's answer, without the optional fields it left empty or sent as something else. `undefined` when it names no run. */
function toPushedRun(value: unknown): PushedRun | undefined {
  if (!isPlainObject(value) || !isString(value.id) || !isString(value.status)) return undefined
  const { id, status, queuePosition, runner } = value

  return {
    id,
    status,
    ...(typeof queuePosition === 'number' && { queuePosition }),
    ...(isPlainObject(runner) &&
      isString(runner.id) && {
        runner: { id: runner.id, ...(isString(runner.slug) && { slug: runner.slug }), ...(isString(runner.type) && { type: runner.type }) },
      }),
  }
}

/**
 * Pushes an OpenAPI document to a connected runner through Kubb Studio. The runner saves it as the input of its
 * `kubb.config` and Studio queues a generation right away. Studio relays the document and stores nothing.
 *
 * A busy Docker or CLI runner answers 429 with the document already saved, so the same call is sent again after
 * `Retry-After`, for up to five minutes. A managed runner queues the run instead.
 *
 * @example
 * ```ts
 * const run = await pushInput({ apiKey: process.env.KUBB_TOKEN!, runner: 'perky-rules-tease', input: await readFile('openapi.yaml', 'utf8') })
 * ```
 */
export async function pushInput({ studioUrl = defaultStudioUrl, apiKey, runner, input, entry, signal }: PushInputOptions): Promise<PushedRun> {
  const url = publicApiUrl({ studioUrl, path: `/runners/${encodeURIComponent(runner)}/push` })
  const body = { input, ...(entry !== undefined && { entry }) }
  const deadline = Date.now() + BUSY_TIMEOUT_MS

  while (true) {
    signal?.throwIfAborted()
    const answer = await sendPush({ url, apiKey, body, signal })
    if ('run' in answer) return answer.run
    if (Date.now() + answer.retryAfterMs > deadline) throw answer.refusal
    await wait({ ms: answer.retryAfterMs, signal })
  }
}

/**
 * Sends the push once. Answers with the run, or for a busy runner with how long to wait and the error to give up
 * with. Throws for any other refusal.
 */
async function sendPush({
  url,
  apiKey,
  body,
  signal,
}: {
  url: URL
  apiKey: string
  body: { input: string; entry?: string | number }
  signal?: AbortSignal | undefined
}): Promise<{ run: PushedRun } | { retryAfterMs: number; refusal: Error }> {
  const timeout = AbortSignal.timeout(PUSH_TIMEOUT_MS)
  // A redirect would forward the API key and the spec to wherever it points.
  const { ok, status, headers, _data } = await ofetch
    .raw<{ run?: unknown; message?: unknown; data?: unknown }>(url.href, {
      method: 'POST',
      headers: { 'x-api-key': apiKey },
      body,
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      ignoreResponseError: true,
    })
    .catch((error: unknown) => {
      if (signal?.aborted) throw error
      if (timeout.aborted) {
        throw new Diagnostics.Error({
          code: Diagnostics.code.inputRequestFailed,
          severity: 'error',
          message: `Kubb Studio did not answer the push within ${PUSH_TIMEOUT_MS / 1_000} seconds`,
          help: 'The runner may already have the spec. Check it in Studio before you push again.',
        })
      }
      throw new Diagnostics.Error({
        code: Diagnostics.code.inputRequestFailed,
        severity: 'error',
        message: `Could not reach Kubb Studio to push the spec: ${describeFetchFailure(error)}`,
        help: 'Check the network and the Studio URL, then push again.',
      })
    })
  if (ok) {
    const run = toPushedRun(_data?.run)
    if (run) return { run }
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequestFailed,
      severity: 'error',
      message: `Kubb Studio returned no run (status ${status})`,
      help: 'Try again later.',
    })
  }

  const upgradeUrl = isPlainObject(_data?.data) ? _data.data.upgradeUrl : undefined
  const refusal = pushRefusal({ status, ...(isString(_data?.message) && { message: _data.message }), ...(isString(upgradeUrl) && { upgradeUrl }) })
  if (status !== 429) throw refusal

  return { retryAfterMs: retryDelay(headers), refusal }
}

/** The wait `Retry-After` asks for, at least a second. A push resends the whole document, so it never retries sooner than asked. */
function retryDelay(headers: Headers): number {
  const ms = retryAfterMs(headers)
  if (ms === undefined) return DEFAULT_RETRY_MS

  return Math.max(ms, 1_000)
}

function pushRefusal({ status, message, upgradeUrl }: { status: number; message?: string; upgradeUrl?: string }): Error {
  const reason = message ? `: ${message}` : ''
  const upgrade = upgradeUrl ? ` Upgrade at ${upgradeUrl}.` : ''

  return new Diagnostics.Error({
    code: Diagnostics.code.inputRequestFailed,
    severity: 'error',
    message: `Kubb Studio refused the push (status ${status})${reason}.${upgrade}`,
    help: pushHelp(status),
  })
}

function pushHelp(status: number): string {
  if (status === 401) return 'Use an organization API key that holds `runner:push`. A key created before that permission existed does not hold it.'
  if (status === 409) return 'Start the runner with `--allow-input-edit`, or set `KUBB_RUNNER_ALLOW_INPUT_EDIT=true` on a Docker runner.'
  if (status === 429) return 'The runner stayed busy. The spec is saved on it, so push again to generate.'
  if (status === 503) return 'Start the runner, then push again.'

  return 'Check the runner ID, the API key, and the spec, then try again.'
}
