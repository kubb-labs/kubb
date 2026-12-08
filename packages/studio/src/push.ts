import { isPlainObject } from '@internals/shared'
import { Diagnostics } from '@kubb/core'
import { ofetch } from 'ofetch'
import { pollDelay, wait } from './snapshot.ts'
import { defaultStudioUrl, secureUrl } from './url.ts'

const PUSH_TIMEOUT_MS = 60_000
/** How long a push keeps retrying a busy runner. */
const BUSY_TIMEOUT_MS = 5 * 60_000

/**
 * The run Studio queued for a push. `queuePosition` is set while a managed runner has it waiting.
 */
export type PushedRun = {
  id: string
  status: string
  queuePosition?: number
  runner?: { id: string; slug?: string; type?: string }
}

export type PushInputOptions = {
  /**
   * Base URL of the Studio instance.
   *
   * @default 'https://kubb.studio'
   */
  studioUrl?: string
  /**
   * Organization `api` key that holds `runner:input`.
   */
  apiKey: string
  /**
   * ID of the connected runner that saves the spec and generates from it.
   */
  runnerId: string
  /**
   * The OpenAPI document, as JSON or YAML text.
   */
  input: string
  /**
   * The `defineConfig(...)` entry to change and run, by its `name` or its index. The first one when omitted.
   */
  config?: string | number
  signal?: AbortSignal
}

function isPushedRun(value: unknown): value is PushedRun {
  return isPlainObject(value) && typeof value.id === 'string' && typeof value.status === 'string'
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
 * const run = await pushInput({ apiKey: process.env.KUBB_TOKEN!, runnerId, input: await readFile('openapi.yaml', 'utf8') })
 * ```
 */
export async function pushInput({ studioUrl = defaultStudioUrl, apiKey, runnerId, input, config, signal }: PushInputOptions): Promise<PushedRun> {
  const url = secureUrl({ studioUrl, path: `/api/runners/${encodeURIComponent(runnerId)}/input` })
  const deadline = Date.now() + BUSY_TIMEOUT_MS

  while (true) {
    signal?.throwIfAborted()
    const timeout = AbortSignal.timeout(PUSH_TIMEOUT_MS)
    // A redirect would forward the API key and the spec to wherever it points.
    const { ok, status, headers, _data } = await ofetch.raw<{ run?: unknown; message?: string; data?: { upgradeUrl?: string } }>(url.href, {
      method: 'PUT',
      headers: { 'x-api-key': apiKey },
      body: { input, ...(config !== undefined && { config }) },
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      ignoreResponseError: true,
    })
    if (ok) {
      if (!isPushedRun(_data?.run))
        throw new Diagnostics.Error({
          code: Diagnostics.code.inputRequestFailed,
          severity: 'error',
          message: `Kubb Studio returned no run (status ${status})`,
          help: 'Try again later.',
        })
      return _data.run
    }

    const delay = pollDelay(headers)
    if (status !== 429 || Date.now() + delay > deadline) {
      const upgrade = _data?.data?.upgradeUrl ? ` Upgrade at ${_data.data.upgradeUrl}.` : ''
      throw new Diagnostics.Error({
        code: Diagnostics.code.inputRequestFailed,
        severity: 'error',
        message: `Kubb Studio refused the push (status ${status})${_data?.message ? `: ${_data.message}` : ''}.${upgrade}`,
        help: pushHelp(status),
      })
    }
    await wait(delay, signal)
  }
}

function pushHelp(status: number): string {
  if (status === 401) return 'Use an organization API key that holds `runner:input`. A key created before that permission existed does not hold it.'
  if (status === 409)
    return 'Start the runner with `--allow-config-edit --allow-save-input`, or set `KUBB_RUNNER_ALLOW_CONFIG_EDIT` and `KUBB_RUNNER_ALLOW_SAVE_INPUT` on a Docker runner.'
  if (status === 429) return 'The runner stayed busy. The spec is saved on it, so push again to generate.'
  if (status === 503) return 'Start the runner, then push again.'

  return 'Check the runner ID, the API key, and the spec, then try again.'
}
