import { toError } from '@internals/utils'
import { InvalidRunnerTokenError } from '../socket/runner-errors.ts'
import { type RenewedRunnerToken, renewRunnerToken } from './pairing.ts'

const REFRESH_EVERY_MS = 24 * 60 * 60 * 1000

/** Share of an expiring token's lifetime after which it is refreshed, picked at random per token so runners spread out. */
export const REFRESH_WINDOW = { min: 0.7, max: 0.85 } as const

/** Bounds for the wait before another try after a failed refresh of an expiring token. */
const RETRY_MIN_MS = 5_000
const RETRY_MAX_MS = 60_000

export type RefreshedToken = { token: string; issuedAt: string; expiresAt: string | undefined }

export type TokenCredentials = { [K in keyof RefreshedToken]?: RefreshedToken[K] | undefined } & { token: string; privateKey?: string | undefined }

export type TokenRefresherOptions = {
  studioUrl: string
  signal: AbortSignal
  warn: (message: string) => void
  getMachineId: () => Promise<string>
  /**
   * The credentials of the host. `set` changes the ones in use, and `save` writes the new token to disk. `replaced`
   * holds every token this refresher traded in, so a host whose processes share a file can leave another token alone.
   */
  credentials: {
    get: () => TokenCredentials
    set: (refreshed: RefreshedToken) => void
    save: (refreshed: RefreshedToken, replaced: ReadonlyArray<string>) => Promise<unknown>
  }
}

function getExpiresAt(credentials: TokenCredentials): number | undefined {
  const expiresAt = Date.parse(credentials.expiresAt ?? '')
  return Number.isFinite(expiresAt) ? expiresAt : undefined
}

/**
 * Keeps the token of a paired runner fresh. Start one with {@link startTokenRefresher}.
 */
export class TokenRefresher {
  readonly #options: TokenRefresherOptions
  // The timer and a rejected token share one request: two refreshes of one token cannot both succeed.
  #refreshing: Promise<boolean> | undefined
  #timer: NodeJS.Timeout | undefined
  #stopped = false
  #jitter: { token: string; share: number } | undefined
  // Writes run one after another, so a later token never lands under an earlier one.
  #writes: Promise<void> = Promise.resolve()
  // Every token traded in, not only the last one: a write that failed leaves an older token on disk.
  readonly #replaced: Array<string> = []

  constructor(options: TokenRefresherOptions) {
    this.#options = options
  }

  refresh({ force = false } = {}): Promise<boolean> {
    return (this.#refreshing ??= this.#refreshOnce(force))
  }

  async #refreshOnce(force: boolean): Promise<boolean> {
    try {
      return await this.#refreshToken(force)
    } finally {
      this.#refreshing = undefined
    }
  }

  async #refreshAndSchedule(): Promise<void> {
    try {
      await this.refresh()
    } finally {
      this.#schedule(this.#nextDelay())
    }
  }

  async #saveAfter({ previous, refreshed }: { previous: Promise<void>; refreshed: RefreshedToken }): Promise<void> {
    await previous
    try {
      await this.#options.credentials.save(refreshed, this.#replaced)
    } catch (error) {
      this.#options.warn(`Could not store the refreshed token: ${toError(error).message}`)
    }
  }

  /** Schedules the next refresh: within {@link REFRESH_WINDOW} of an expiring token's lifetime, else daily. */
  start(): void {
    this.#schedule(this.#nextDelay())
  }

  stop(): void {
    this.#stopped = true
    clearTimeout(this.#timer)
  }

  /** Resolves once every refreshed token so far is on disk. */
  written(): Promise<void> {
    return this.#writes
  }

  // When the current token is due, in epoch milliseconds.
  #dueAt(): number {
    const credentials = this.#options.credentials.get()
    const issuedAt = Date.parse(credentials.issuedAt ?? '')
    // A token stored by a release without refresh has no issue date, so it is due now.
    if (!Number.isFinite(issuedAt)) return 0
    const expiresAt = getExpiresAt(credentials)
    if (expiresAt === undefined) return issuedAt + REFRESH_EVERY_MS

    return issuedAt + Math.ceil(Math.max(0, expiresAt - issuedAt) * this.#share(credentials.token))
  }

  #share(token: string): number {
    if (this.#jitter?.token !== token) {
      this.#jitter = { token, share: REFRESH_WINDOW.min + (REFRESH_WINDOW.max - REFRESH_WINDOW.min) * Math.random() }
    }
    return this.#jitter.share
  }

  #nextDelay(): number {
    const now = Date.now()
    const due = this.#dueAt() - now
    if (due > 0) return due
    // Still due: the last try failed, or Studio had nothing to refresh.
    const expiresAt = getExpiresAt(this.#options.credentials.get())
    if (expiresAt === undefined || expiresAt <= now) return REFRESH_EVERY_MS

    return Math.min(RETRY_MAX_MS, Math.max(RETRY_MIN_MS, (expiresAt - now) / 2))
  }

  #schedule(delay: number): void {
    clearTimeout(this.#timer)
    if (this.#stopped || this.#options.signal.aborted) return
    this.#timer = setTimeout(() => {
      void this.#refreshAndSchedule()
    }, delay)
    this.#timer.unref()
  }

  #store(renewed: RenewedRunnerToken): void {
    const { credentials } = this.#options
    const issuedAt = Date.now()
    const refreshed = {
      token: renewed.token,
      issuedAt: new Date(issuedAt).toISOString(),
      expiresAt: renewed.expiresIn === undefined ? undefined : new Date(issuedAt + renewed.expiresIn * 1000).toISOString(),
    }
    this.#replaced.push(credentials.get().token)
    credentials.set(refreshed)
    if (this.#timer) this.#schedule(this.#nextDelay())
    // Not awaited: a keychain prompt can hold the write past the new token's expiry, and renewal must go on meanwhile.
    this.#writes = this.#saveAfter({ previous: this.#writes, refreshed })
  }

  // Resolves whether the token changed; a failure keeps the old one.
  async #refreshToken(force: boolean): Promise<boolean> {
    const { studioUrl, signal, warn, getMachineId, credentials } = this.#options
    if (!force && Date.now() < this.#dueAt()) return false
    const replaced = credentials.get().token
    try {
      const renewed = await renewRunnerToken({
        studioUrl,
        token: replaced,
        machineId: await getMachineId(),
        privateKey: credentials.get().privateKey,
        signal,
      })
      // A pairing that finished meanwhile owns the credentials now.
      if (!renewed || credentials.get().token !== replaced) return false
      this.#store(renewed)
      return true
    } catch (error) {
      if (!signal.aborted && !(error instanceof InvalidRunnerTokenError)) warn(`Could not refresh the runner token: ${toError(error).message}`)
      return false
    }
  }
}

/**
 * Refreshes the token now when it is due, then each time it comes due until `stop`.
 */
export async function startTokenRefresher(options: TokenRefresherOptions): Promise<TokenRefresher> {
  const refresher = new TokenRefresher(options)
  await refresher.refresh()
  refresher.start()
  return refresher
}
