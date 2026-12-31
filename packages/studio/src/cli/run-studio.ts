import { hostname } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { defaultStudioUrl, loadConfigs, logLevel as logLevelMap } from '@internals/shared'
import {
  canUseTTY,
  createPlainWriter,
  createSpinner,
  exitCode,
  exitCodeOf,
  isRichOutput,
  logBlock,
  logIntro,
  logOutro,
  logStep,
  logTip,
  nameProcess,
  trackRun,
} from '@internals/shared/cli'
import { isCIEnvironment } from '@internals/utils'
import type { CLIOptions, Config } from '@kubb/core'
import { Diagnostics, eventName } from '@kubb/core'
import { version } from '../../package.json'
import { connectRunner } from '../session/connect-runner.ts'
import { InvalidRunnerTokenError } from '../runner/runner-errors.ts'
import { PAIRING_CODE_PREFIX, pairRunner, PairingCanceledError, redeemPairingCode } from '../pairing/pairing.ts'
import type { RunnerPermission } from '../protocol.ts'
import type { RunnerConnection, RunnerEvent } from '../runner/runner-events.ts'
import { generateRunnerKey } from '../runner/runner-key.ts'
import { startTokenRefresher, type TokenRefresher } from '../pairing/token-refresher.ts'
import '../runner/studio-diagnostics.ts'
import { type studioPermissionArgs, toRunnerPermissions } from './args.ts'
import { clearCredentials, type Credentials, getMachineId, getTokenStore, readCredentials, readPairedStudioUrl, updateCredentials } from './credentials.ts'
import { copyToClipboard } from './copy-to-clipboard.ts'
import { loadBuild } from './load-build.ts'
import { openInBrowser } from './open-in-browser.ts'
import { CTRL_C, createKeyListener } from './keys.ts'
import { formatPermissionSummary, resolvePermissions } from './resolve-permissions.ts'
import { SessionLog } from './session-log.ts'

export type StudioOptions = {
  /**
   * Current `@kubb/studio` version, reported to Studio and used for the telemetry payload.
   */
  version: string
  configPath?: string | undefined
  /**
   * Base URL of the Studio instance, for a self-hosted deployment. Resolved before it reaches here,
   * since stored credentials are bound to it.
   */
  studioUrl: string
  /**
   * What Studio may do in this project. Each flag grants outright; the rest are asked once per
   * project through {@link resolvePermissions}.
   */
  permission: Record<RunnerPermission, boolean>
  /**
   * Whether to open the approval page in a browser during pairing.
   */
  autoOpen: boolean
  logLevel?: CLIOptions['logLevel'] | undefined
}

export type BuildOptions = Pick<StudioOptions, 'configPath' | 'studioUrl' | 'logLevel'> & {
  /**
   * Stable identity for the CI runner. Falls back to CI auto-detection.
   */
  id?: string | undefined
  /** Identity of another CI runner to also compare with. Falls back to CI auto-detection. */
  baseId?: string | undefined
  /** An exact version for the build. Studio refuses a version that is not valid semver, already exists, or is not higher than the last release. */
  packageVersion?: string | undefined
  /** How to raise the project's last release when no `packageVersion` is given. A date project refuses it. */
  bump?: 'patch' | 'minor' | 'major' | undefined
  /**
   * Print the result as one JSON object instead of a summary.
   */
  json?: boolean | undefined
}

/** The flags a `kubb studio` subcommand parsed; each one is optional since a subcommand declares only the flags it uses. */
export type StudioValues = {
  config?: string | undefined
  url?: string | undefined
  open?: boolean
  /** `kubb studio start --attach`: stay in this terminal instead of starting the background worker. */
  attach?: boolean
  /** `kubb studio run --detach`: start the background worker instead of staying in this terminal. */
  detach?: boolean
  logLevel?: CLIOptions['logLevel'] | undefined
} & Partial<Record<keyof typeof studioPermissionArgs, boolean>>

export type LoginOptions = {
  /**
   * Aborting this cancels an in-flight pairing request or poll and rejects with
   * {@link PairingCanceledError}. Wired to `kubb studio`'s shutdown signal, so Ctrl+C during
   * pairing cancels it instead of leaving the poll running.
   */
  signal?: AbortSignal | undefined
  /**
   * Credentials from before this login. When the fresh pairing resolves to the same runner on the
   * same Studio, its saved project permissions carry forward instead of being asked again.
   * Left out for an explicitly requested `kubb studio pair`, which always starts clean.
   */
  previousCredentials?: Credentials | null
}

/**
 * Pairs this machine with Studio and stores the resulting token.
 *
 * The CLI holds a code and the browser approves it, rather than the user copying a token out of
 * the UI. The token comes back over the CLI's own HTTPS POST, so it never lands in a URL, a
 * server log, or a `Referer` header.
 */
export async function login({ studioUrl, autoOpen }: StudioOptions, { signal, previousCredentials }: LoginOptions = {}): Promise<Credentials> {
  const spinner = createSpinner()
  // A retry notice stays on screen a while before the countdown takes the line back.
  let retryUntil = 0
  // The spinner only starts once a code is shown.
  let waiting = false
  let countdown: NodeJS.Timeout | undefined

  try {
    const privateKey = generateRunnerKey()
    const { token, runner, organization } = await pairRunner({
      studioUrl,
      type: 'local',
      name: path.basename(process.cwd()),
      hostname: hostname(),
      machineId: await getMachineId(),
      privateKey,
      signal,
      onCode: (session) => {
        logStep(
          [
            'Pair this machine',
            `${styleText('dim', 'Open')}   ${styleText('cyan', session.verification_uri)}`,
            `${styleText('dim', 'Code')}   ${styleText('bold', session.user_code)}`,
          ].join('\n'),
        )

        if (autoOpen) {
          openInBrowser(session.verification_uri_complete)
        }

        // Same fallback as the poll in `pairRunner`, so the countdown ends when polling does.
        const deadline = Date.now() + (session.expires_in > 0 ? session.expires_in : 600) * 1000
        let copied = false
        const waitingText = () =>
          `Waiting for approval  ${styleText('dim', `expires in ${formatCountdown(deadline - Date.now())}${copied ? ' · code copied' : ''} · ctrl+c to cancel`)}`
        clearInterval(countdown)
        spinner.start(waitingText())
        waiting = true
        // Plain output prints every message, so only an animated spinner ticks.
        if (isRichOutput()) countdown = setInterval(() => Date.now() > retryUntil && spinner.message(waitingText()), 1000)
        // Not awaited: the code shows at once, and the spinner picks up the copy when it lands.
        const copy = async () => {
          copied = await copyToClipboard(session.user_code)
        }
        void copy()
      },
      onRetry: (error) => {
        retryUntil = Date.now() + 5000
        spinner.message(`Could not reach Kubb Studio, retrying: ${error.message}`)
      },
    })
    clearInterval(countdown)
    spinner.stop(`Paired as ${runner.name}${organization?.slug ? ` · org ${organization.slug}` : ''}`)

    const paired: Credentials = {
      studioUrl,
      token,
      issuedAt: new Date().toISOString(),
      privateKey,
      runnerId: runner.id,
      runnerSlug: runner.slug,
      ...(organization?.slug ? { organizationSlug: organization.slug } : {}),
    }
    const credentials = await updateCredentials((stored) => {
      // Read under the lock, so permissions saved while the pairing waited are kept.
      const previous = stored ?? previousCredentials
      const keepsIdentity = previous?.studioUrl === studioUrl && previous.runnerId === runner.id
      return { ...paired, ...(keepsIdentity && previous.projects ? { projects: previous.projects } : {}) }
    })

    console.log(`Token stored in ${await getTokenStore()}`)

    return credentials
  } catch (error) {
    clearInterval(countdown)
    if (waiting) {
      spinner.stop(error instanceof PairingCanceledError ? 'Pairing canceled' : 'Pairing failed')
    }
    throw error
  }
}

/**
 * The environment variable an MCP client sets to a one-time pairing code from `kubb_start_runner`.
 * It is read from the environment, so the code never shows in the process list.
 */
export const PAIRING_CODE_ENV = 'KUBB_STUDIO_PAIRING_CODE'

/**
 * Takes the pairing code out of the environment, so a background worker, a reconnect, or a child
 * process never sends a spent code again. Resolves `undefined` when none is set.
 */
export function takePairingCode(): string | undefined {
  const code = process.env[PAIRING_CODE_ENV]?.trim()
  delete process.env[PAIRING_CODE_ENV]
  if (!code) return undefined
  if (!code.startsWith(PAIRING_CODE_PREFIX)) {
    // The value is not echoed: it may be a secret set in the wrong variable.
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidArgument,
      severity: 'error',
      message: `${PAIRING_CODE_ENV} is not a Kubb Studio pairing code. Codes start with \`${PAIRING_CODE_PREFIX}\`.`,
      help: 'Ask the MCP client for a new code with the kubb_start_runner tool.',
    })
  }
  return code
}

/**
 * Pairs this machine with a one-time code from an MCP client and stores the token. No person
 * approves it and no browser opens. Studio answers at once, so a refused code fails the run.
 */
export async function redeemPairing(
  { studioUrl }: Pick<StudioOptions, 'studioUrl'>,
  { pairingCode, signal }: { pairingCode: string; signal?: AbortSignal | undefined },
): Promise<Credentials> {
  const privateKey = generateRunnerKey()
  const { token, runner, organization, expiresIn } = await redeemPairingCode({
    studioUrl,
    pairingCode,
    name: path.basename(process.cwd()),
    machineId: await getMachineId(),
    privateKey,
    signal,
  })
  const issuedAt = Date.now()
  const paired: Credentials = {
    studioUrl,
    token,
    issuedAt: new Date(issuedAt).toISOString(),
    expiresAt: new Date(issuedAt + expiresIn * 1000).toISOString(),
    pairedWith: 'code',
    privateKey,
    runnerId: runner.id,
    runnerSlug: runner.slug,
    ...(organization?.slug ? { organizationSlug: organization.slug } : {}),
  }
  // Pairing again from the same client and machine finds the same runner, so its saved permissions carry forward.
  const credentials = await updateCredentials((stored) => {
    const keepsIdentity = stored?.studioUrl === studioUrl && stored.runnerId === runner.id
    return { ...paired, ...(keepsIdentity && stored.projects ? { projects: stored.projects } : {}) }
  })

  logStep(`Paired as ${runner.name}${organization?.slug ? ` · org ${organization.slug}` : ''} with a pairing code`)
  console.log(`Token stored in ${await getTokenStore()}`)

  return credentials
}

/** Time left on a pairing code as `m:ss`, never below `0:00`. */
function formatCountdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000))

  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/**
 * Loads the project's Kubb config the same way `kubb generate` does, one entry per `defineConfig(...)` entry.
 */
export async function loadProjectConfigs(options: Pick<StudioOptions, 'configPath' | 'logLevel'>): Promise<{ configPath: string; configs: Array<Config> }> {
  const { configPath, configs } = await loadConfigs({ configPath: options.configPath, logLevel: options.logLevel })

  if (!configs.length) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.configNotFound,
      severity: 'error',
      message: 'Config not defined, create a kubb.config.ts or pass it with --config',
    })
  }

  // `loadConfigs` resolves this to an absolute path. Relativized here, once, so the permission prompt
  // and Studio both show the project-relative form. Studio gets the absolute project root on its own,
  // for the links that open a file in a local editor.
  return { configPath: path.relative(process.cwd(), configPath) || configPath, configs }
}

export type PreparedConnection = {
  configPath: string
  credentials: Credentials
  permissions: StudioOptions['permission']
}

/** Validates the project and resolves pairing and permissions before starting its worker. */
export async function prepareConnection(options: StudioOptions, signal?: AbortSignal): Promise<PreparedConnection> {
  const { configPath } = await loadProjectConfigs(options)
  const pairingCode = takePairingCode()
  const stored = pairingCode ? null : await readCredentials()
  const credentials = await (async () => {
    // A pairing code is a fresh request to pair, so it wins over a stored pairing.
    if (pairingCode) return redeemPairing(options, { pairingCode, signal })
    if (stored?.studioUrl === options.studioUrl) return stored
    if (isCIEnvironment()) {
      throw new Diagnostics.Error({
        code: Diagnostics.code.studioNotPaired,
        severity: 'error',
        message: `Not paired with ${options.studioUrl}. In CI, run \`kubb studio build\` instead, or run \`kubb studio pair\` on a machine with a browser.`,
      })
    }
    return login(options, { signal })
  })()
  const permissions = await resolveConnectionPermissions(options, credentials, configPath)
  return { configPath, credentials, permissions }
}

/**
 * A runner paired with a code runs with no person to answer, so only the flags grant permissions,
 * such as `--allow-write` alone for a factory. Any other runner asks once per project.
 */
function resolveConnectionPermissions(options: StudioOptions, credentials: Credentials, configPath: string): Promise<StudioOptions['permission']> {
  if (credentials.pairedWith === 'code') return Promise.resolve({ ...options.permission })
  return resolvePermissions(options, credentials, configPath)
}

export type WorkerState = 'starting' | 'connected' | 'reconnecting' | 'authentication required' | 'stopped'

/** Hands over each event of the connection in turn, then settles the way the connection ended. */
async function follow({ runner, onEvent }: { runner: RunnerConnection; onEvent: (event: RunnerEvent) => Promise<void> }): Promise<void> {
  for await (const event of runner.events) await onEvent(event)
  await runner.closed
}

/** Runs the same project connection in the foreground or in a background worker. */
export async function connect(
  options: StudioOptions,
  context: {
    prepared?: PreparedConnection
    signal?: AbortSignal | undefined
    onState?: (state: WorkerState) => void | Promise<void>
    onCredentials?: (credentials: Credentials) => void
  } = {},
): Promise<void> {
  const shutdown = new AbortController()
  const signal = AbortSignal.any([shutdown.signal, context.signal ?? shutdown.signal])
  const stop = () => shutdown.abort()
  // Ctrl+C, SIGINT, and SIGTERM exit with 130 or 143, as in `kubb generate --watch`. `b` hands the session off and exits with 0.
  let interruptCode: number | undefined
  const onInterrupt = () => {
    interruptCode ??= exitCode.sigint
    stop()
  }
  const onTerminate = () => {
    interruptCode ??= exitCode.sigterm
    stop()
  }
  const processEvents = process as unknown as NodeJS.EventEmitter
  if (!context.signal) {
    processEvents.once('SIGINT', onInterrupt)
    processEvents.once('SIGTERM', onTerminate)
  }
  let unwatch: (() => void) | undefined
  let refresher: TokenRefresher | undefined
  try {
    if (!context.prepared) await assertNoBackgroundWorker()
    const prepared = context.prepared ?? (await prepareConnection(options, signal))
    let { credentials, permissions } = prepared
    const { configPath } = prepared
    let hinted = false
    // Set by a fresh pairing until it connects, so a token rejected right after approval fails the run instead of looping.
    let pairedAgain = false
    let recovered = false

    refresher = await startTokenRefresher({
      studioUrl: options.studioUrl,
      signal,
      warn: (message) => options.logLevel !== 'silent' && console.log(styleText('yellow', message)),
      getMachineId,
      credentials: {
        get: () => credentials,
        set: (refreshed) => {
          credentials = { ...credentials, ...refreshed }
          context.onCredentials?.(credentials)
        },
        // Only the token changes on disk, so permissions saved since this run read the file are kept.
        // Strict, so a keychain that does not answer shows as a warning and the new token is not dropped silently.
        save: (refreshed, replaced) =>
          updateCredentials((stored) => (stored && replaced.includes(stored.token) ? { ...stored, ...refreshed } : undefined), { strict: true }),
      },
    })

    // The background worker writes to a log file, so it gets the plain logger rather than the
    // animated one. The logger covers the connection and each generation run.
    const log = new SessionLog({
      version: options.version,
      logLevel: logLevelMap[options.logLevel ?? 'info'],
      ...(context.onState ? { writer: createPlainWriter((line) => console.log(line)) } : {}),
    })
    // `b` hands the session to the background worker; only a foreground run in a terminal listens.
    const listens = !context.onState && process.stdin.isTTY && canUseTTY()
    let background = false
    const onConnected = async () => {
      pairedAgain = false
      recovered = false
      await context.onState?.('connected')
      if (listens && !unwatch) {
        const onBackground = () => {
          background = true
          stop()
        }
        unwatch = createKeyListener({ keys: { b: onBackground, B: onBackground, [CTRL_C]: onInterrupt } })?.restore
      }
      if (hinted || context.onState || options.logLevel === 'silent') return
      hinted = true
      logConnected({ runnerId: credentials.runnerId, permissions, listens })
    }
    const onEvent = async (event: RunnerEvent) => {
      await log.push(event)
      if (event.type === eventName.studioConnected) await onConnected()
      if (event.type === eventName.studioDisconnected && event.data.retryDelayMs !== undefined) await context.onState?.('reconnecting')
    }

    while (true) {
      try {
        const runner = connectRunner({
          token: () => credentials.token,
          privateKey: credentials.privateKey,
          studioUrl: options.studioUrl,
          configPath,
          version: options.version,
          root: process.cwd(),
          runnerType: 'local',
          permissions,
          loadConfigs: async () => (await loadProjectConfigs(options)).configs,
          loadBuild: () => loadBuild({ roots: [path.dirname(path.resolve(configPath)), process.cwd()] }),
          onRun: (run) => log.watch(run),
          signal,
        })
        await follow({ runner, onEvent })
        break
      } catch (error) {
        if (!(error instanceof InvalidRunnerTokenError)) throw error
        // The answer to an earlier refresh may have been lost, so the token is traded in once more.
        if (!recovered && !pairedAgain) {
          recovered = true
          if (await refresher.refresh({ force: true })) continue
        }
        await context.onState?.('authentication required')
        await clearCredentials(credentials.token)
        // A spent code cannot be redeemed again, and no person is there to approve a browser pairing.
        if (credentials.pairedWith === 'code') throw refused(error.message, 'Ask the MCP client for a new pairing code.')
        const pairCommand = pairCommandFor(options.studioUrl)
        if (pairedAgain) throw refused(`${error.message} Studio rejected the newly approved token too.`, `Run \`${pairCommand}\` and try again.`)
        if (context.onState || isCIEnvironment() || !canUseTTY()) throw refused(error.message, `Run \`${pairCommand}\` to pair again.`)

        // The pairing prompts need stdin back.
        unwatch?.()
        unwatch = undefined
        console.log(styleText('yellow', `${error.message} Pairing again...`))
        credentials = await login(options, { signal, previousCredentials: credentials })
        context.onCredentials?.(credentials)
        pairedAgain = true
        permissions = await resolveConnectionPermissions(options, credentials, configPath)
      }
    }
    // Stops the "Ready for runs" spinner, which would otherwise keep drawing under the closing line.
    await log.close()
    unwatch?.()
    if (background) {
      await handOffToWorker(options)
      return
    }
    if (!context.onState && signal.aborted && options.logLevel !== 'silent') logOutro('Disconnected')
  } catch (error) {
    if (!(error instanceof PairingCanceledError)) throw error
  } finally {
    // Closes the connection when the events could not be printed.
    stop()
    refresher?.stop()
    // A refreshed token is the only one Studio still accepts, so it reaches disk before the run ends.
    await refresher?.written()
    unwatch?.()
    processEvents.off('SIGINT', onInterrupt)
    processEvents.off('SIGTERM', onTerminate)
    if (interruptCode) process.exitCode = interruptCode
  }
}

/** Starts the background worker for this project after `b` ends the foreground session. */
async function handOffToWorker(options: StudioOptions): Promise<void> {
  const { startWorker } = await import('./background.ts')
  await startWorker(options, () => prepareConnection(options))
  if (options.logLevel !== 'silent') logOutro('Running in the background · kubb studio stop')
}

/** Refuses a foreground run while the background worker owns this project. */
async function assertNoBackgroundWorker(): Promise<void> {
  const { getWorkerStatus } = await import('./background.ts')
  if (!(await getWorkerStatus()).running) return
  throw new Diagnostics.Error({
    code: Diagnostics.code.studioWorkerFailed,
    severity: 'error',
    message: 'This project is running in the background. Run `kubb studio stop` first.',
  })
}

/** The `kubb studio pair` command for a hint, with `--url` for a self-hosted Studio, since clearing the credentials drops the paired URL. */
function pairCommandFor(studioUrl: string): string {
  return studioUrl === defaultStudioUrl ? 'kubb studio pair' : `kubb studio pair --url ${studioUrl}`
}

function refused(message: string, help: string): Error {
  return new Diagnostics.Error({ code: Diagnostics.code.studioRefused, severity: 'error', message, help })
}

/** Prints the runner ID, the project, and its permissions once, after the first connect. */
function logConnected({ runnerId, permissions, listens }: { runnerId: string; permissions: StudioOptions['permission']; listens: boolean }): void {
  logBlock([
    // An MCP client passes this ID to `kubb_generate`.
    `${styleText('dim', 'Runner ID')}  ${runnerId}`,
    `${styleText('dim', 'Project')}  ${path.basename(process.cwd())}   ${styleText('dim', formatPermissionSummary(permissions))}`,
    styleText('dim', listens ? 'Press b to keep running in the background, Ctrl+C to disconnect' : 'Press Ctrl+C to disconnect'),
  ])
  logTip()
}

/**
 * Runs a Studio command from its parsed flags: builds the {@link StudioOptions}, prints the intro,
 * and reports the run to telemetry. A failure is printed and sets the exit code instead of throwing.
 */
export async function runStudio(
  values: StudioValues,
  action: (options: StudioOptions) => Promise<unknown>,
  { block = false, json = false }: { block?: boolean | undefined; json?: boolean | undefined } = {},
): Promise<void> {
  nameProcess()
  const options: StudioOptions = {
    version,
    configPath: values.config,
    // Without `--url`, a project keeps talking to the Studio it paired with.
    studioUrl: values.url ?? (await readPairedStudioUrl()) ?? defaultStudioUrl,
    permission: toRunnerPermissions(values),
    autoOpen: values.open ?? true,
    logLevel: values.logLevel,
  }
  const report = trackRun({ command: 'studio', hrStart: process.hrtime(), version })

  try {
    if (options.logLevel !== 'silent' && !json) {
      logIntro({
        warning: styleText('yellow', 'This feature is still under development, use with caution'),
        block,
      })
    }

    await action(options)

    await report({ status: 'success' })
  } catch (error) {
    const diagnostic = Diagnostics.from(error)
    await report({ status: 'failed', diagnostics: [diagnostic] })
    console.error(Diagnostics.format(diagnostic).join('\n'))
    process.exitCode = exitCodeOf(error)
  }
}
