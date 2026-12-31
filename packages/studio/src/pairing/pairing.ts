import { hash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { describeFetchFailure, isKeyOf, isRecord, post, toError } from '@internals/utils'
import { Diagnostics } from '@kubb/core'
import {
  getRunnerPostQuantumPublicKey,
  getRunnerPublicKey,
  getTokenRefreshPayload,
  signRunnerPayload,
  signRunnerPayloadPostQuantum,
} from '../runner/runner-key.ts'
import { InvalidRunnerTokenError } from '../runner/runner-errors.ts'
import { RunnerSignatureContext, type TokenRefreshProof } from '../protocol.ts'
import { defaultStudioUrl, secureUrl } from '@kubb/core/internal'
import '../runner/studio-diagnostics.ts'

const DEVICE_CODE_PATH = '/api/device/code'
const DEVICE_TOKEN_PATH = '/api/device/token'

/**
 * RFC 8628 device-authorization response from Studio's `POST /api/device/code`.
 * Field names match the RFC; the CLI polls with `device_code` and shows `user_code` to the user.
 */
export type PairingSession = {
  device_code: string
  user_code: string
  verification_uri: string
  verification_uri_complete: string
  expires_in: number
  interval: number
}

export type PairingResult = {
  /**
   * Bearer token for this machine. Write credentials with mode 0600 and never log the value.
   */
  token: string
  runner: {
    /**
     * Stable runner id in Studio.
     */
    id: string
    /**
     * Short slug used in logs and the UI (for example `brave-otter`).
     */
    slug: string
    /**
     * Display name chosen at pairing time.
     */
    name: string
  }
  /**
   * The organization that approved the pairing. Absent when Studio sends none.
   */
  organization?: { slug: string }
}

/**
 * What this machine registers as. Any member may approve `local` (`kubb studio`); only an admin may
 * approve `user` (the Docker image). A `ci` runner never pairs.
 */
export type PairingRunnerType = 'local' | 'user'

/** Labels, not secrets: a person approving the code in the browser is what authorizes a pairing. */
const CLIENT_IDS = { cli: 'kubb-cli', runner: 'kubb-runner' } as const

/**
 * Thrown when a caller aborts `startPairing` or `pollForPairingToken` through their `signal`, such
 * as a `kubb studio` shutdown mid-pairing. Distinct from a denial or an expired code, so a host can
 * exit quietly instead of reporting a pairing failure. It extends `Error`, not `Diagnostics.Error`,
 * on purpose: a cancel is not a problem to report, so it carries no diagnostic code.
 */
export class PairingCanceledError extends Error {
  constructor() {
    super('Pairing was canceled')
    this.name = 'PairingCanceledError'
  }
}

/** Ends a message from Studio, which may leave the period out, with one. */
function withPeriod(message: string): string {
  return message.trim().replace(/(?<![.!?])$/, '.')
}

/** Thrown when the code expired unapproved. A fresh code can still succeed. */
export class PairingExpiredError extends Diagnostics.Error {
  constructor(message?: unknown) {
    super({
      code: Diagnostics.code.studioRefused,
      severity: 'error',
      message: typeof message === 'string' && message.trim() ? withPeriod(message) : 'The pairing code expired before anyone approved it.',
      help: 'Run the command again for a new code, and approve it in Kubb Studio within 5 minutes.',
    })
    this.name = 'PairingExpiredError'
  }
}

/** Thrown when the pairing was denied in the browser, including by the organization's runner limit. */
export class PairingDeniedError extends Diagnostics.Error {
  constructor(message?: unknown) {
    super({
      code: Diagnostics.code.studioRefused,
      severity: 'error',
      message: typeof message === 'string' && message.trim() ? withPeriod(message) : 'Pairing was denied in the browser.',
      help: 'Pair again and approve the code in Kubb Studio. When the plan reached its runner limit, remove a runner first.',
    })
    this.name = 'PairingDeniedError'
  }
}

export type StartPairingOptions = {
  studioUrl?: string | undefined
  type: PairingRunnerType
  /**
   * Display name for the runner, usually the project or machine name.
   */
  name: string
  hostname: string
  /**
   * A stable secret the host keeps for this machine. Studio stores its hash against the runner, so
   * the same machine pairing again rotates one runner's token instead of creating a second runner.
   */
  machineId: string
  /**
   * The runner key from `generateRunnerKey`. Only its public half is sent.
   */
  privateKey?: string | undefined
  /**
   * Aborting this cancels the request in flight and rejects with {@link PairingCanceledError}.
   */
  signal?: AbortSignal | undefined
}

/**
 * Asks Studio for a pairing code, sending the hashed machine id with it.
 */
export async function startPairing({
  studioUrl = defaultStudioUrl,
  type,
  name,
  hostname,
  machineId,
  privateKey,
  signal,
}: StartPairingOptions): Promise<PairingSession> {
  const pqPublicKey = privateKey ? getRunnerPostQuantumPublicKey(privateKey) : undefined
  const request = async (path: string) => {
    const { ok, status, data } = await post<PairingSession>(secureUrl({ studioUrl, path }).href, {
      body: {
        client_id: type === 'local' ? CLIENT_IDS.cli : CLIENT_IDS.runner,
        name,
        hostname,
        machine_token: hash('sha256', machineId),
        ...(type !== 'local' && { runner_kind: type }),
        ...(privateKey && { public_key: getRunnerPublicKey(privateKey) }),
        ...(pqPublicKey && { pq_public_key: pqPublicKey }),
      },
      signal,
    })
    if (!ok) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.inputRequestFailed,
        severity: 'error',
        message: `Kubb Studio answered the pairing request with status ${status}`,
        help: 'Try again later. If it keeps failing, check the Kubb Studio status.',
      })
    }

    return data
  }

  try {
    const pairing = await request(DEVICE_CODE_PATH)
    if (typeof pairing?.device_code !== 'string') {
      throw new Diagnostics.Error({
        code: Diagnostics.code.studioProtocol,
        severity: 'error',
        message: 'Kubb Studio returned no pairing code',
        help: 'Try again later. If it keeps failing, check the Kubb Studio status.',
      })
    }

    return pairing
  } catch (error) {
    if (signal?.aborted) {
      throw new PairingCanceledError()
    }

    throw error
  }
}

export type PollForPairingTokenOptions = {
  studioUrl?: string | undefined
  session: PairingSession
  /**
   * Aborting this stops polling and rejects with {@link PairingCanceledError}, whether the abort
   * lands between polls or during the wait for the next one.
   */
  signal?: AbortSignal | undefined
  /** Called when a poll could not reach Studio. Polling carries on. */
  onRetry?: ((error: Error) => void) | undefined
}

/** The body of a poll as it crosses the network: an approved pairing, or an RFC 8628 error. No field is trusted as typed. */
type PollResponse = {
  token?: unknown
  runner?: unknown
  organization?: unknown
  /** An RFC 8628 code, such as `authorization_pending`, `slow_down`, `expired_token`, or `access_denied`. */
  error?: unknown
  /**
   * Why, when Studio has something more useful to say than the RFC code. An approval that hits
   * the organization's runner limit comes back as `access_denied` with the limit spelled out.
   */
  error_description?: unknown
}

async function waitForNextPoll({ ms, signal }: { ms: number; signal?: AbortSignal | undefined }): Promise<void> {
  if (signal?.aborted) throw new PairingCanceledError()
  await delay(ms, undefined, { signal }).catch(() => {
    throw new PairingCanceledError()
  })
}

async function requestPairingToken({
  studioUrl,
  session,
  signal,
}: {
  studioUrl: string
  session: PairingSession
  signal?: AbortSignal | undefined
}): Promise<PollResponse> {
  // A denial, an expiry, and "not yet" all come back as 4xx with a body to switch on.
  const { status, data: _data } = await post<PollResponse>(secureUrl({ studioUrl, path: DEVICE_TOKEN_PATH }).href, {
    body: { device_code: session.device_code },
    signal,
  })
  if (status >= 500 || !_data || typeof _data !== 'object') {
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequestFailed,
      severity: 'error',
      message: `Kubb Studio answered with status ${status}`,
      help: 'Try again later.',
    })
  }
  return _data
}

// The wait before the next poll, or a throw when Studio's answer ends the pairing.
function nextPollInterval({ response, intervalMs }: { response: PollResponse; intervalMs: number }): number {
  if (typeof response.error !== 'string') {
    throw new Diagnostics.Error({
      code: Diagnostics.code.studioProtocol,
      severity: 'error',
      message: 'Kubb Studio returned an empty pairing response, pair again',
    })
  }
  if (response.error === 'authorization_pending') return intervalMs
  if (response.error === 'slow_down') return intervalMs + 5_000
  if (response.error === 'access_denied') throw new PairingDeniedError(response.error_description)
  if (response.error === 'expired_token' || response.error === 'invalid_grant') throw new PairingExpiredError(response.error_description)

  throw new Diagnostics.Error({
    code: Diagnostics.code.studioRefused,
    severity: 'error',
    message: typeof response.error_description === 'string' && response.error_description ? response.error_description : `Pairing failed (${response.error})`,
    help: 'Pair again with `kubb studio pair`.',
  })
}

/** The approved pairing in `response`, or `undefined` while there is none. Only an organization with a slug counts. */
function toPairingResult(response: PollResponse): PairingResult | undefined {
  if (typeof response.token !== 'string' || !isRunner(response.runner)) return undefined
  const slug = organizationSlugOf(response.organization)

  return { token: response.token, runner: response.runner, ...(slug && { organization: { slug } }) }
}

/**
 * Polls until the user approves or denies, honoring the server's `slow_down` back-off.
 *
 * Studio's own endpoint is used rather than the auth layer's `/device/token`, because an approved
 * Kubb pairing is worth a runner bearer token, not a user session.
 *
 * @throws {PairingExpiredError} when the code expires before anyone approves it.
 * @throws {PairingDeniedError} when the pairing is denied in the browser.
 * @throws {PairingCanceledError} when `signal` aborts.
 */
export async function pollForPairingToken({ studioUrl = defaultStudioUrl, session, signal, onRetry }: PollForPairingTokenOptions): Promise<PairingResult> {
  // Both fields cross the network, so neither is trusted as-is: a missing or zero `interval` would
  // spin the poll loop, and a missing or zero `expires_in` would expire the code before the first
  // poll. `> 0` is also false for `NaN` and for a missing field, so it doubles as the type guard.
  const deadline = Date.now() + (session.expires_in > 0 ? session.expires_in : 600) * 1000
  let intervalMs = (session.interval > 0 ? session.interval : 5) * 1000

  while (Date.now() < deadline) {
    await waitForNextPoll({ ms: intervalMs, signal })
    const response = await requestPairingToken({ studioUrl, session, signal }).catch((error: unknown) => {
      if (signal?.aborted) throw new PairingCanceledError()
      // Studio can be briefly unreachable (a deploy) while the code is still valid, so retry.
      onRetry?.(toError(error))
      return undefined
    })
    if (!response) continue
    const pairing = toPairingResult(response)
    if (pairing) return pairing
    intervalMs = nextPollInterval({ response, intervalMs })
  }

  throw new PairingExpiredError()
}

export type PairRunnerOptions = StartPairingOptions & {
  /** Shows the code to whoever approves it. Called again for each fresh code. */
  onCode: (session: PairingSession, attempt: number) => void | Promise<void>
  /** Called when a poll could not reach Studio. Polling carries on. */
  onRetry?: ((error: Error) => void) | undefined
  /**
   * Codes to ask for in total when one expires unapproved. A denial or abort ends it at once.
   * @default 1
   */
  maxAttempts?: number | undefined
}

/**
 * Pairs this machine with Studio: asks for a code, hands it to the host to show, and waits for approval.
 */
export async function pairRunner({ onCode, onRetry, maxAttempts = 1, ...options }: PairRunnerOptions): Promise<PairingResult> {
  for (let attempt = 1; ; attempt++) {
    const session = await startPairing(options)
    await onCode(session, attempt)

    try {
      return await pollForPairingToken({ studioUrl: options.studioUrl, session, signal: options.signal, onRetry })
    } catch (error) {
      if (!(error instanceof PairingExpiredError) || attempt >= maxAttempts) {
        throw error
      }
    }
  }
}

const REFRESH_TIMEOUT_MS = 15_000

export type RefreshRunnerTokenOptions = {
  studioUrl?: string | undefined
  token: string
  /**
   * The secret the machine paired with.
   */
  machineId: string
  /**
   * The stored runner key, which signs the request.
   */
  privateKey?: string | undefined
  signal?: AbortSignal | undefined
  /**
   * How long to wait for an answer, in milliseconds.
   *
   * @default 15000
   */
  timeout?: number | undefined
}

export type RenewedRunnerToken = {
  token: string
  /** Seconds until `token` expires. Only an `mcp` runner's token has one, an hour. */
  expiresIn?: number | undefined
}

/**
 * Trades the runner's token for a new one and resolves how long it lasts. The old token stops working
 * at once, so store the new one first. Resolves `undefined` when there is nothing to refresh, and rejects
 * with {@link InvalidRunnerTokenError} when the token is refused.
 */
export async function renewRunnerToken({
  studioUrl = defaultStudioUrl,
  token,
  machineId,
  privateKey,
  signal,
  timeout = REFRESH_TIMEOUT_MS,
}: RefreshRunnerTokenOptions): Promise<RenewedRunnerToken | undefined> {
  const deadline = AbortSignal.timeout(timeout)
  const signedAt = Date.now()
  const signed = privateKey ? { privateKey, context: RunnerSignatureContext.TOKEN_REFRESH, payload: getTokenRefreshPayload({ token, signedAt }) } : undefined
  const pqSignature = signed && signRunnerPayloadPostQuantum(signed)
  const proof: TokenRefreshProof | undefined = signed
    ? { signed_at: signedAt, signature: signRunnerPayload(signed), ...(pqSignature && { pq_signature: pqSignature }) }
    : undefined
  // Sent once: a second attempt would send a token the first may have retired.
  const { status, data: _data } = await post<{ token?: unknown; expires_in?: unknown; error?: unknown }>(
    secureUrl({ studioUrl, path: DEVICE_TOKEN_PATH }).href,
    {
      body: { grant_type: 'refresh_token', refresh_token: token, machine_id: machineId, ...proof },
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    },
  ).catch((error: unknown) => {
    if (deadline.aborted && !signal?.aborted) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.inputRequestFailed,
        severity: 'error',
        message: `Kubb Studio did not answer the token refresh within ${timeout} ms`,
        help: 'The token is unchanged. Try again later.',
      })
    }
    throw error
  })

  // A kind that does not renew its own token (managed or CI) answers `unauthorized_client`, and a dead token `invalid_grant`.
  if (status === 400 && _data?.error === 'unauthorized_client') return undefined
  if (status === 400 && _data?.error === 'invalid_grant') throw new InvalidRunnerTokenError(studioUrl)
  if (status < 200 || status >= 300) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequestFailed,
      severity: 'error',
      message: `Kubb Studio answered the token refresh with status ${status}`,
      help: 'The token is unchanged. Try again later.',
    })
  }
  if (typeof _data?.token !== 'string' || !_data.token) {
    throw new Diagnostics.Error({ code: Diagnostics.code.studioProtocol, severity: 'error', message: 'Kubb Studio answered the token refresh without a token' })
  }

  return { token: _data.token, expiresIn: toExpiresIn(_data.expires_in) }
}

// `expires_in` crosses the network, so only a positive, finite number of seconds counts.
function toExpiresIn(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

/** Prefix of a one-time pairing code from the `kubb_start_runner` MCP tool. */
export const PAIRING_CODE_PREFIX = 'kubb_pair_'

/**
 * Why Studio refused a pairing code:
 * - `invalid_grant`: the code is unknown, already used, or its connection was revoked.
 * - `expired_token`: the code is older than its 5 minutes.
 * - `access_denied`: the plan's MCP runner limit is reached.
 */
export type PairingCodeErrorCode = 'invalid_grant' | 'expired_token' | 'access_denied'

const PAIRING_CODE_MESSAGES: Record<PairingCodeErrorCode, string> = {
  invalid_grant: 'Kubb Studio did not accept the pairing code. It is unknown, already used, or its connection was revoked.',
  expired_token: 'The pairing code expired. Codes last 5 minutes.',
  access_denied: 'Kubb Studio refused the pairing: the plan reached its MCP runner limit.',
}

/** Thrown when Studio refuses a pairing code. Never send that code again. */
export class PairingCodeError extends Diagnostics.Error {
  readonly code: PairingCodeErrorCode

  constructor({ code, description }: { code: PairingCodeErrorCode; description?: string | undefined }) {
    super({
      code: Diagnostics.code.studioRefused,
      severity: 'error',
      message: description?.trim() ? withPeriod(description) : PAIRING_CODE_MESSAGES[code],
      help: code === 'access_denied' ? 'Remove an MCP runner in Studio, or upgrade the plan.' : 'Ask the MCP client for a new code.',
    })
    this.name = 'PairingCodeError'
    this.code = code
  }
}

export type RedeemedPairing = PairingResult & {
  /** Seconds until `token` expires: 3600 for an `mcp` runner. */
  expiresIn: number
}

export type RedeemPairingCodeOptions = {
  studioUrl?: string | undefined
  /** The one-time `kubb_pair_` code. Never log it. */
  pairingCode: string
  name: string
  /** A stable machine secret. Only its SHA-256 is sent, so pairing again finds the same runner. */
  machineId: string
  /** The runner key from `generateRunnerKey`, which signs every handshake and refresh. Only its public half is sent. */
  privateKey: string
  signal?: AbortSignal | undefined
}

type RedeemResponse = {
  token?: unknown
  expires_in?: unknown
  runner?: unknown
  organization?: unknown
  error?: unknown
  error_description?: unknown
}

/**
 * Redeems a one-time pairing code for a runner token, with no person approving it. Studio answers
 * at once, so nothing polls, and a refused code is never sent again.
 *
 * @throws {PairingCodeError} when Studio refuses the code.
 * @throws {PairingCanceledError} when `signal` aborts.
 */
export async function redeemPairingCode({
  studioUrl = defaultStudioUrl,
  pairingCode,
  name,
  machineId,
  privateKey,
  signal,
}: RedeemPairingCodeOptions): Promise<RedeemedPairing> {
  // Sent once: a second attempt would send a code the first may have spent.
  const send = (path: string) =>
    post<RedeemResponse>(secureUrl({ studioUrl, path }).href, {
      body: {
        pairing_code: pairingCode,
        machine_token: hash('sha256', machineId),
        name,
        public_key: getRunnerPublicKey(privateKey),
        pq_public_key: getRunnerPostQuantumPublicKey(privateKey),
      },
      signal,
    })
  const { status, data: _data } = await send(DEVICE_TOKEN_PATH).catch((error: unknown) => {
    if (signal?.aborted) throw new PairingCanceledError()
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequestFailed,
      severity: 'error',
      message: `Could not reach Kubb Studio to redeem the pairing code: ${describeFetchFailure(error).replaceAll(pairingCode, '[redacted]')}`,
      help: 'The code may still be valid. Check the network and run the command again before it expires.',
    })
  })

  const data: RedeemResponse = _data && typeof _data === 'object' ? _data : {}
  // Studio's own words are passed on, never the code, should an answer ever echo it.
  const redact = (text: unknown) => (typeof text === 'string' && text ? text.replaceAll(pairingCode, '[redacted]') : undefined)
  const description = redact(data.error_description)
  if (typeof data.error === 'string' && isKeyOf(PAIRING_CODE_MESSAGES, data.error)) {
    throw new PairingCodeError({ code: data.error, description })
  }
  const expiresIn = toExpiresIn(data.expires_in)
  if (status < 200 || status >= 300 || typeof data.token !== 'string' || !data.token || !isRunner(data.runner) || expiresIn === undefined) {
    const reason = redact(data.error)
    throw new Diagnostics.Error({
      code: Diagnostics.code.inputRequestFailed,
      severity: 'error',
      message: description ?? `Kubb Studio answered the pairing code with status ${status}${reason ? ` (${reason})` : ''}`,
      help: 'Ask the MCP client for a new code, then try again.',
    })
  }

  const slug = organizationSlugOf(data.organization)

  return { token: data.token, runner: data.runner, ...(slug && { organization: { slug } }), expiresIn }
}

// Crosses the network, so only an organization with a slug counts.
function organizationSlugOf(organization: unknown): string | undefined {
  const slug = isRecord(organization) ? organization.slug : undefined
  return typeof slug === 'string' && slug ? slug : undefined
}

function isRunner(runner: unknown): runner is PairingResult['runner'] {
  if (!isRecord(runner)) return false
  const { id, slug, name } = runner
  return typeof id === 'string' && typeof slug === 'string' && typeof name === 'string'
}
