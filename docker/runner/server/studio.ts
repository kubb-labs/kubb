import { hostname } from 'node:os'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { x } from 'tinyexec'
import { Hookable, type KubbHooks } from '@kubb/core'
import { connectRunner, defaultStudioUrl, generateRunnerKey, InvalidRunnerTokenError, pairRunner, PairingCanceledError, renewRunnerToken } from '@kubb/studio'
import runnerPackage from '../package.json' with { type: 'json' }
import kubbPackage from 'kubb/package.json' with { type: 'json' }
import { loadConfigs } from './utils/loadConfigs.ts'
import { logger, maskToken } from './utils/logger.ts'
import { findDeprecatedEnv, resolveStudioRuntimeConfig } from './utils/runtimeConfig.ts'
import { type CredentialStore, type Credentials, createCredentialStore } from './utils/storage.ts'

const version = runnerPackage.version
const kubbVersion = kubbPackage.version

/**
 * How many codes pairing asks Studio for when each expires with nobody having approved it yet.
 * Bounded so an operator who never opens the browser cannot keep this loop running forever.
 */
const MAX_PAIRING_ATTEMPTS = 5

/** How often the runner trades its token for a new one, well inside Studio's 30-day default lifetime. */
const REFRESH_EVERY_MS = 24 * 60 * 60 * 1000
const REFRESH_TIMEOUT_MS = 15_000
/** How long a replica waits for the first process to store the token it just refreshed. */
const REFRESH_SETTLE_MS = 2_000

/**
 * Set on every process this host spawns, to the process's 1-based index among its siblings.
 * Its own presence is also the recursion guard: a spawned process always inherits
 * `KUBB_RUNNER_MAX_CONCURRENT=1`, so it spawns nothing further.
 */
const REPLICA_INDEX_ENV = 'KUBB_RUNNER_REPLICA_INDEX'
const REPLICA_RESTART_DELAY_MS = 1_000
const MAX_REPLICA_RESTART_DELAY_MS = 30_000
const REPLICA_STABLE_UPTIME_MS = 30_000

type RuntimeConfig = ReturnType<typeof resolveStudioRuntimeConfig>

export type RunnerOptions = {
  /**
   * Aborting the signal ends pairing, the connection, and every replica.
   */
  signal: AbortSignal
}

type ReplicaOptions = {
  index: number
  entry: string
  port: number
}

type RejectedCredentials = {
  token: string
  error: InvalidRunnerTokenError
}

// Permissions whose variable has a different name than the protocol key.
const renamedPermissionEnv: Record<string, string> = {
  allowInstall: 'KUBB_RUNNER_ALLOW_ADD',
  allowSaveInput: 'KUBB_RUNNER_ALLOW_INPUT_EDIT',
  allowReadAst: 'KUBB_RUNNER_ALLOW_READ_INPUT',
}

/**
 * The environment variable that grants `permission`, e.g. `allowConfigEdit` → `KUBB_RUNNER_ALLOW_CONFIG_EDIT`.
 */
function permissionEnv(permission: string): string {
  return renamedPermissionEnv[permission] ?? `KUBB_RUNNER_${permission.replace(/[A-Z]/g, (char) => `_${char}`).toUpperCase()}`
}

/**
 * One runner process: it pairs with Kubb Studio, keeps its token fresh, supervises its replicas,
 * and holds the connection open until shutdown.
 */
class Runner {
  #signal: AbortSignal
  #config: RuntimeConfig
  #studioUrl: string
  #replicaIndex: number
  #store: CredentialStore = createCredentialStore()
  #hooks = new Hookable<KubbHooks>()
  #credentials: Credentials | null = null
  #runnerSlug: string | undefined
  // Cleared once a session connects, so a token rejected straight after its approval fails the run
  // instead of pairing in a loop.
  #freshlyPaired = false
  // Cleared once a session connects, so a rejected token is traded in at most once.
  #recovered = false

  constructor({ signal }: RunnerOptions) {
    this.#signal = signal
    this.#config = resolveStudioRuntimeConfig(process.env)
    this.#studioUrl = this.#config.studioUrl ?? defaultStudioUrl
    this.#replicaIndex = Number.parseInt(process.env[REPLICA_INDEX_ENV] ?? '0', 10)
    this.#registerHooks()
  }

  get #isPrimary(): boolean {
    return this.#replicaIndex === 0
  }

  get #isReplica(): boolean {
    return this.#replicaIndex > 0
  }

  // Only the first process refreshes: its replicas share the stored token, and two refreshes of
  // one token cannot both succeed. A pre-issued token is Studio's to rotate.
  get #canRefresh(): boolean {
    return !this.#config.token && this.#isPrimary
  }

  get #permissions() {
    const { allowWrite, allowConfigEdit, allowInstall, allowUpdate, allowRemove, allowSaveInput, allowExec, allowRead, allowReadAst } = this.#config

    return { allowWrite, allowConfigEdit, allowInstall, allowUpdate, allowRemove, allowSaveInput, allowExec, allowRead, allowReadAst }
  }

  get #current(): Credentials {
    if (!this.#credentials) throw new Error('Runner has no credentials yet')

    return this.#credentials
  }

  /**
   * Pairs the runner with Kubb Studio on its first start, then reuses the stored token. Studio
   * rejecting the token forgets it and pairs again, and shutdown ends the connection.
   */
  async run(): Promise<void> {
    this.#logBoot()

    try {
      this.#credentials = (await this.#store.read(this.#studioUrl)) ?? (await this.#fromEnv()) ?? (await this.#pairAgain())
      this.#runnerSlug = this.#credentials.runnerSlug

      if (this.#canRefresh) {
        await this.#refresh()
        const timer = setInterval(() => void this.#refresh(), REFRESH_EVERY_MS)
        timer.unref()
        this.#signal.addEventListener('abort', () => clearInterval(timer), { once: true })
      }

      // Credentials are on storage now, so every replica below reconnects with them straight away
      // instead of racing this process to pair. Only the first process spawns: each one it starts
      // inherits KUBB_RUNNER_MAX_CONCURRENT=1, so replicas resolve 1 and spawn nothing further.
      if (this.#isPrimary) {
        this.#startReplicas()
      }

      await this.#connect()
    } catch (error: unknown) {
      // Shutdown mid-pairing is a shutdown, not a failure.
      if (error instanceof PairingCanceledError) {
        return
      }

      throw error
    }
  }

  #logBoot(): void {
    const { root, replicas, hasSecret, token } = this.#config

    logger.info('runner:boot', `Kubb Runner v${version} (kubb v${kubbVersion})`)
    logger.info('runner:boot', 'Resolved configuration', {
      studioUrl: this.#studioUrl,
      root,
      replicas,
      replicaIndex: this.#replicaIndex || undefined,
      ...this.#permissions,
    })

    if (!hasSecret && !token) {
      logger.warn('runner:boot', 'KUBB_RUNNER_SECRET not set, so this runner pairs as a new runner after losing its storage volume')
    }
    for (const message of findDeprecatedEnv(process.env)) logger.warn('runner:boot', message)
  }

  #registerHooks(): void {
    const hooks = this.#hooks

    hooks.hook('studio:connected', ({ runner, versions }) => {
      this.#runnerSlug = runner.slug
      this.#freshlyPaired = false
      this.#recovered = false
      logger.success('runner:connect', 'Connected to Kubb Studio', {
        runnerSlug: this.#runnerSlug,
        studioVersion: versions.studio,
        runnerVersion: versions.runner,
        kubbVersion: versions.kubb,
      })
    })
    hooks.hook('studio:disconnected', ({ code, reason }) =>
      logger.warn('runner:connect', 'Disconnected from Kubb Studio', { runnerSlug: this.#runnerSlug, code, reason }),
    )
    hooks.hook('studio:reconnecting', ({ delayMs }) =>
      logger.info('runner:connect', 'Retrying connection to Kubb Studio', { runnerSlug: this.#runnerSlug, delayMs }),
    )
    hooks.hook('studio:warn', ({ message, permission }) =>
      logger.warn('runner:connect', 'Kubb Studio warning', {
        runnerSlug: this.#runnerSlug,
        message: permission ? `${message}; set ${permissionEnv(permission)}=true to allow it` : message,
      }),
    )
    hooks.hook('studio:error', ({ error }) =>
      logger.error('runner:connect', 'Kubb Studio connection error', { runnerSlug: this.#runnerSlug, message: error.message }),
    )
    hooks.hook('studio:command', ({ command, info }) => logger.info('runner:rpc', 'Studio command finished', { runnerSlug: this.#runnerSlug, command, info }))
    hooks.hook('kubb:error', ({ error }) =>
      logger.error('runner:rpc', 'Kubb error', {
        runnerSlug: this.#runnerSlug,
        message: error.cause instanceof Error ? `${error.message}: ${error.cause.message}` : error.message,
      }),
    )
  }

  /**
   * Asks Studio to pair this machine and waits for an admin to approve it, requesting a fresh code
   * whenever one expires unapproved.
   *
   * The code and the approval URL go to the container logs, which is where the operator reads them.
   * The token never does: it is written straight to storage, in a folder only the owner can read.
   */
  async #pair(): Promise<Credentials> {
    const studioUrl = this.#studioUrl
    const privateKey = generateRunnerKey()
    const { token, runner } = await pairRunner({
      studioUrl,
      type: 'user',
      name: `kubb-runner on ${hostname()}`,
      hostname: hostname(),
      machineId: await this.#store.getMachineId(),
      privateKey,
      signal: this.#signal,
      maxAttempts: MAX_PAIRING_ATTEMPTS,
      onCode: (session, attempt) => {
        if (attempt > 1) {
          logger.warn('runner:pair', 'Approval code expired before anyone used it, requesting a new one', { attempt, maxAttempts: MAX_PAIRING_ATTEMPTS })
        }
        logger.info('runner:pair', 'Waiting to be paired', { url: session.verification_uri_complete, code: session.user_code })
      },
      onRetry: (error) => logger.warn('runner:pair', 'Could not reach Kubb Studio while waiting for approval, retrying', { message: error.message }),
    })
    const credentials: Credentials = { studioUrl, token, runnerSlug: runner.slug, issuedAt: new Date().toISOString(), privateKey }
    await this.#store.write(credentials)

    logger.success('runner:pair', 'Paired', { runnerSlug: runner.slug })

    return credentials
  }

  async #pairAgain(): Promise<Credentials> {
    const credentials = await this.#pair()
    this.#freshlyPaired = true

    return credentials
  }

  // A pre-issued token skips pairing: Studio minted it for this container and nobody is around to
  // approve a code. Written to storage so replicas and restarts reuse it like a paired one.
  async #fromEnv(): Promise<Credentials | null> {
    const { token, runnerSlug } = this.#config
    if (!token) return null

    const credentials: Credentials = { studioUrl: this.#studioUrl, token, runnerSlug }
    await this.#store.write(credentials)
    logger.info('runner:boot', 'Using the pre-issued token from KUBB_RUNNER_TOKEN', { runnerSlug })

    return credentials
  }

  /**
   * Trades a token older than a day for a new one and stores it, so a container that keeps running
   * rotates its own token and never has to be approved again. Returns the credentials it was given
   * when nothing was due. The open connection stays up: Studio moves it to the new token.
   */
  async #renew(credentials: Credentials, { force = false } = {}): Promise<Credentials> {
    if (!force && credentials.issuedAt && Date.now() - Date.parse(credentials.issuedAt) < REFRESH_EVERY_MS) return credentials

    const renewed = await renewRunnerToken({
      studioUrl: credentials.studioUrl,
      token: credentials.token,
      machineId: await this.#store.getMachineId(),
      privateKey: credentials.privateKey,
      signal: this.#signal,
      timeout: REFRESH_TIMEOUT_MS,
    })
    // A Studio without the route, or a kind of runner whose token has no deadline.
    if (!renewed) return credentials

    const refreshed: Credentials = { ...credentials, token: renewed.token, issuedAt: new Date().toISOString() }
    // The old token is already dead, so the new one is kept in memory even when storage fails.
    await this.#store.write(refreshed).catch((error: Error) =>
      logger.error('runner:reauth', 'Could not store the refreshed token', {
        runnerSlug: credentials.runnerSlug,
        message: maskToken({ message: error.message, token: refreshed.token }),
      }),
    )
    logger.info('runner:reauth', 'Refreshed the runner token', { runnerSlug: credentials.runnerSlug })

    return refreshed
  }

  async #refresh(): Promise<void> {
    this.#credentials = await this.#renew(this.#current).catch((error: Error) => {
      if (!this.#signal.aborted) {
        logger.warn('runner:reauth', 'Could not refresh the runner token', {
          runnerSlug: this.#runnerSlug,
          message: maskToken({ message: error.message, token: this.#current.token }),
        })
      }

      return this.#current
    })
  }

  async #recover(token: string): Promise<{ credentials: Credentials; refreshed: boolean } | null> {
    // A replica gives the primary time to save its new token before checking storage.
    if (this.#isReplica) await delay(REFRESH_SETTLE_MS, undefined, { signal: this.#signal }).catch(() => undefined)

    const stored = await this.#store.read(this.#studioUrl)
    if (stored && stored.token !== token) return { credentials: stored, refreshed: false }
    if (!this.#canRefresh || this.#recovered) return null

    // Studio accepts one more refresh on the replaced token if the first response was lost.
    const refreshed = await this.#renew(this.#current, { force: true }).catch(() => this.#current)

    return refreshed.token === token ? null : { credentials: refreshed, refreshed: true }
  }

  async #useReplacement(token: string): Promise<boolean> {
    // A refresh in this process may already have replaced the token.
    if (this.#current.token !== token) return true

    const replacement = await this.#recover(token)
    if (!replacement) return false

    this.#recovered ||= replacement.refreshed
    this.#credentials = replacement.credentials

    return true
  }

  async #handleRejected({ token, error }: RejectedCredentials): Promise<void> {
    const runnerSlug = this.#runnerSlug
    const message = maskToken({ message: error.message, token })

    if (this.#isReplica) {
      // Replicas cannot refresh or pair. The supervisor restarts them with backoff to reload storage.
      logger.warn('runner:reauth', 'Replica token rejected; will retry stored credentials', { runnerSlug, message })
      throw error
    }

    if (this.#config.token) {
      // Nobody can approve a pairing code for this container. Exit and let the host restart it
      // once Studio has issued a new token.
      logger.error('runner:reauth', 'Studio rejected the pre-issued token, exiting', { runnerSlug, message })
      await this.#store.clear()
      throw error
    }

    // The runner was deleted in Studio, or its token was revoked. Keeping it only produces 4001s.
    logger.warn('runner:reauth', 'Studio rejected the token, requesting a new pairing code', { runnerSlug, message })
    await this.#store.clear()
    this.#credentials = await this.#pairAgain()
  }

  async #connect(): Promise<void> {
    const { configPath, resolvedConfigPath, root, maxRetryDelay, heartbeatInterval } = this.#config

    while (true) {
      const { token, privateKey } = this.#current

      try {
        await connectRunner({
          token,
          privateKey,
          studioUrl: this.#studioUrl,
          configPath,
          // Studio sees only a 503 for a failed connect(), so the reason goes in this log.
          loadConfigs: () =>
            loadConfigs(resolvedConfigPath).catch((error: Error) => {
              logger.error('runner:config', error.message, { configPath })
              throw error
            }),
          version,
          root,
          permissions: this.#permissions,
          maxRetryDelay,
          heartbeatInterval,
          hooks: this.#hooks,
          signal: this.#signal,
        })

        return
      } catch (error) {
        if (!(error instanceof InvalidRunnerTokenError) || this.#freshlyPaired) throw error
        if (!(await this.#useReplacement(token))) {
          await this.#handleRejected({ token, error })
        }
      }
    }
  }

  #startReplicas(): void {
    const { replicas } = this.#config
    if (replicas < 2) return

    const entry = process.argv[1]
    if (!entry) throw new Error('Cannot spawn replica processes: no entrypoint script on process.argv')

    const basePort = Number.parseInt(process.env.PORT ?? '3000', 10)
    for (let index = 1; index < replicas; index += 1) {
      void this.#spawnReplica({ index, entry, port: basePort + index })
    }
  }

  /** Runs one pinned replica and restarts it with capped backoff until shutdown. */
  async #spawnReplica({ index, entry, port }: ReplicaOptions): Promise<void> {
    const signal = this.#signal
    let restartDelay = REPLICA_RESTART_DELAY_MS

    while (!signal.aborted) {
      const startedAt = Date.now()
      try {
        const result = await x(process.execPath, [entry], {
          signal,
          throwOnError: true,
          nodeOptions: {
            env: { ...process.env, PORT: String(port), KUBB_RUNNER_MAX_CONCURRENT: '1', [REPLICA_INDEX_ENV]: String(index) },
            stdio: 'inherit',
          },
        })
        logger.warn('runner:replica', 'Replica process exited unexpectedly, restarting it', { index, code: result.exitCode })
      } catch (error) {
        if (signal.aborted) return
        logger.warn('runner:replica', 'Replica process failed, restarting it', {
          index,
          message: error instanceof Error ? error.message : String(error),
        })
      }

      if (signal.aborted) return
      if (Date.now() - startedAt >= REPLICA_STABLE_UPTIME_MS) restartDelay = REPLICA_RESTART_DELAY_MS
      await delay(restartDelay, undefined, { signal }).catch(() => undefined)
      restartDelay = Math.min(restartDelay * 2, MAX_REPLICA_RESTART_DELAY_MS)
    }
  }
}

export type { Runner }

/**
 * Creates the runner for this process. Call `run()` to pair with Kubb Studio and hold the connection.
 */
export function createRunner(options: RunnerOptions): Runner {
  return new Runner(options)
}
