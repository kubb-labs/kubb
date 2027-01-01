import path from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { defaultStudioUrl, logLevel as logLevelMap } from '@kubb/core/internal'
import { canUseTTY, createPlainWriter, exitCode, logBlock, logOutro, logTip } from '@kubb/core/internal/terminal'
import { isCIEnvironment } from '@internals/utils'
import { Diagnostics } from '@kubb/core'
import { connectRunner } from '../runner/connect-runner.ts'
import { InvalidRunnerTokenError } from '../socket/runner-errors.ts'
import { PairingCanceledError } from '../pairing/pairing.ts'
import { type RunnerConnection, type RunnerEvent, studioEventName } from '../socket/runner-events.ts'
import { startTokenRefresher, type TokenRefresher } from '../pairing/token-refresher.ts'
import '../socket/studio-diagnostics.ts'
import { CredentialStore, type Credentials } from './credentials.ts'
import { loadBuild } from '../builds/load-build.ts'
import { login, redeemPairing, takePairingCode } from './pair-machine.ts'
import { CTRL_C, createKeyListener } from './key-listener.ts'
import { formatPermissionSummary, resolvePermissions } from './resolve-permissions.ts'
import { loadProjectConfigs, type StudioOptions } from './run-studio.ts'
import { SessionLog } from './session-log.ts'

export type PreparedConnection = {
  configPath: string
  credentials: Credentials
  permissions: StudioOptions['permission']
}

/** Validates the project and resolves pairing and permissions before starting its worker. */
export async function prepareConnection(options: StudioOptions, signal?: AbortSignal): Promise<PreparedConnection> {
  const { configPath } = await loadProjectConfigs(options)
  const pairingCode = takePairingCode()
  const stored = pairingCode ? undefined : await new CredentialStore().read()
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
  return resolvePermissions(options, credentials, { configPath })
}

export type WorkerState = 'starting' | 'connected' | 'reconnecting' | 'authentication required' | 'stopped'

/** Hands over each event of the connection in turn, then settles the way the connection ended. */
async function follow({ runner, onEvent }: { runner: RunnerConnection; onEvent: (event: RunnerEvent) => Promise<void> }): Promise<void> {
  for await (const event of runner.events) await onEvent(event)
  await runner.closed
}

export type ConnectContext = {
  prepared?: PreparedConnection | undefined
  signal?: AbortSignal | undefined
  onState?: ((state: WorkerState) => void | Promise<void>) | undefined
  onCredentials?: ((credentials: Credentials) => void) | undefined
}

/** What one project connection keeps between reconnects. */
type ProjectConnection = {
  options: StudioOptions
  context: ConnectContext
  signal: AbortSignal
  configPath: string
  credentials: Credentials
  permissions: StudioOptions['permission']
  stop: () => void
  onInterrupt: () => void
  /** `b` hands the session to the background worker; only a foreground run in a terminal listens. */
  listens: boolean
  hinted: boolean
  /** Set by a fresh pairing until it connects, so a token rejected right after approval fails the run instead of looping. */
  pairedAgain: boolean
  recovered: boolean
  background: boolean
  unwatch: (() => void) | undefined
  refresher: TokenRefresher | undefined
}

function startConnectionRefresher(connection: ProjectConnection): Promise<TokenRefresher> {
  const { options, context, signal } = connection

  const store = new CredentialStore()
  return startTokenRefresher({
    studioUrl: options.studioUrl,
    signal,
    warn: (message) => options.logLevel !== 'silent' && console.log(styleText('yellow', message)),
    getMachineId: () => store.machineId(),
    credentials: {
      get: () => connection.credentials,
      set: (refreshed) => {
        connection.credentials = { ...connection.credentials, ...refreshed }
        context.onCredentials?.(connection.credentials)
      },
      // Only the token changes on disk, so permissions saved since this run read the file are kept.
      save: (refreshed, replaced) => store.saveRefreshedToken(refreshed, replaced),
    },
  })
}

async function onConnected(connection: ProjectConnection): Promise<void> {
  const { options, context } = connection
  connection.pairedAgain = false
  connection.recovered = false
  await context.onState?.('connected')
  if (connection.listens && !connection.unwatch) {
    const onBackground = () => {
      connection.background = true
      connection.stop()
    }
    connection.unwatch = createKeyListener({ keys: { b: onBackground, B: onBackground, [CTRL_C]: connection.onInterrupt } })?.restore
  }
  if (connection.hinted || context.onState || options.logLevel === 'silent') return
  connection.hinted = true
  logConnected({ runnerId: connection.credentials.runnerId, permissions: connection.permissions, listens: connection.listens })
}

/** Trades the rejected token in once. Resolves `true` when a new token is ready to connect with. */
async function tradeInToken(connection: ProjectConnection, refresher: TokenRefresher): Promise<boolean> {
  // The answer to an earlier refresh may have been lost, so the token is traded in once more.
  if (connection.recovered || connection.pairedAgain) return false
  connection.recovered = true
  return refresher.refresh({ force: true })
}

/** Pairs again in this terminal after Studio rejected the token, or throws when no person can approve it. */
async function pairAgain(connection: ProjectConnection, error: InvalidRunnerTokenError): Promise<void> {
  const { options, context, signal, configPath } = connection
  await context.onState?.('authentication required')
  await new CredentialStore().clear(connection.credentials.token)
  // A spent code cannot be redeemed again, and no person is there to approve a browser pairing.
  if (connection.credentials.pairedWith === 'code') throw refused(error.message, 'Ask the MCP client for a new pairing code.')
  const pairCommand = pairCommandFor(options.studioUrl)
  if (connection.pairedAgain) throw refused(`${error.message} Studio rejected the newly approved token too.`, `Run \`${pairCommand}\` and try again.`)
  if (context.onState || isCIEnvironment() || !canUseTTY()) throw refused(error.message, `Run \`${pairCommand}\` to pair again.`)

  // The pairing prompts need stdin back.
  connection.unwatch?.()
  connection.unwatch = undefined
  console.log(styleText('yellow', `${error.message} Pairing again...`))
  connection.credentials = await login(options, { signal, previousCredentials: connection.credentials })
  context.onCredentials?.(connection.credentials)
  connection.pairedAgain = true
  connection.permissions = await resolveConnectionPermissions(options, connection.credentials, configPath)
}

/** Opens one connection to Studio and follows it to its end. */
async function serveOnce({ connection, log }: { connection: ProjectConnection; log: SessionLog }): Promise<void> {
  const { options, context, signal, configPath } = connection
  const onEvent = async (event: RunnerEvent) => {
    await log.push(event)
    if (event.type === studioEventName.connected) await onConnected(connection)
    if (event.type === studioEventName.disconnected && event.data.retryDelayMs !== undefined) await context.onState?.('reconnecting')
  }
  const runner = connectRunner({
    token: () => connection.credentials.token,
    privateKey: connection.credentials.privateKey,
    studioUrl: options.studioUrl,
    configPath,
    version: options.version,
    root: process.cwd(),
    runnerType: 'local',
    permissions: connection.permissions,
    loadConfigs: async () => (await loadProjectConfigs(options)).configs,
    loadBuild: () => loadBuild({ roots: [path.dirname(path.resolve(configPath)), process.cwd()] }),
    onRun: (run) => log.watch(run),
    signal,
  })
  await follow({ runner, onEvent })
}

/** Serves the project until its connection ends, with a fresh token or pairing after Studio rejects the token. */
async function serveProject({ connection, log, refresher }: { connection: ProjectConnection; log: SessionLog; refresher: TokenRefresher }): Promise<void> {
  while (true) {
    try {
      await serveOnce({ connection, log })
      return
    } catch (error) {
      if (!(error instanceof InvalidRunnerTokenError)) throw error
      if (await tradeInToken(connection, refresher)) continue
      await pairAgain(connection, error)
    }
  }
}

/** Serves a prepared project, then closes the session the way it ended. */
async function serveConnection(connection: ProjectConnection): Promise<void> {
  const { options, context, signal } = connection
  const refresher = await startConnectionRefresher(connection)
  connection.refresher = refresher

  // The background worker writes to a log file, so it gets the plain logger rather than the
  // animated one. The logger covers the connection and each generation run.
  const log = new SessionLog({
    version: options.version,
    logLevel: logLevelMap[options.logLevel ?? 'info'],
    ...(context.onState ? { writer: createPlainWriter((line) => console.log(line)) } : {}),
  })
  connection.listens = !context.onState && process.stdin.isTTY && canUseTTY()

  await serveProject({ connection, log, refresher })
  // Stops the "Ready for runs" spinner, which would otherwise keep drawing under the closing line.
  await log.close()
  connection.unwatch?.()
  if (connection.background) {
    await handOffToWorker(options)
    return
  }
  if (!context.onState && signal.aborted && options.logLevel !== 'silent') logOutro('Disconnected')
}

/** Runs the same project connection in the foreground or in a background worker. */
export async function connect(options: StudioOptions, context: ConnectContext = {}): Promise<void> {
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
  const processEvents = process
  if (!context.signal) {
    processEvents.once('SIGINT', onInterrupt)
    processEvents.once('SIGTERM', onTerminate)
  }
  let connection: ProjectConnection | undefined
  try {
    if (!context.prepared) await assertNoBackgroundWorker()
    const { configPath, credentials, permissions } = context.prepared ?? (await prepareConnection(options, signal))
    connection = {
      options,
      context,
      signal,
      configPath,
      credentials,
      permissions,
      stop,
      onInterrupt,
      listens: false,
      hinted: false,
      pairedAgain: false,
      recovered: false,
      background: false,
      unwatch: undefined,
      refresher: undefined,
    }
    await serveConnection(connection)
  } catch (error) {
    if (!(error instanceof PairingCanceledError)) throw error
  } finally {
    // Closes the connection when the events could not be printed.
    stop()
    connection?.refresher?.stop()
    // A refreshed token is the only one Studio still accepts, so it reaches disk before the run ends.
    await connection?.refresher?.written()
    connection?.unwatch?.()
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
