import { randomUUID } from 'node:crypto'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { settled } from '@internals/utils'
import { eventName } from '@kubb/core'
import { RpcSession } from 'capnweb'
import { version as kubbVersion } from '../../package.json'
import { IncompatibleRunnerError, InvalidRunnerTokenError } from '../socket/runner-errors.ts'
import { SOCKET_PATH, RunnerCloseCode, type RunnerConnectInfo } from '../protocol.ts'
import { type RunnerConnection, RunnerEvents } from '../socket/runner-events.ts'
import { createWebSocketRpc, type OpenRpc, type Session } from '../socket/rpc.ts'
import { defaultStudioUrl, secureUrl } from '@kubb/core/internal'
import { Runner } from './runner.ts'
import { type ConnectRunnerOptions, NO_PERMISSIONS, type ResolvedConnectRunnerOptions, type ServeRunnerOptions } from './runner-options.ts'

const HEARTBEAT_INTERVAL_MS = 30_000
// Studio marks a runner offline after its liveness window, so a slower cadence would look dead.
const MAX_HEARTBEAT_INTERVAL_MS = 60_000
// A shorter cadence sends pings back to back, each racing its own timeout.
const MIN_HEARTBEAT_INTERVAL_MS = 1_000
const PING_TIMEOUT_MS = 10_000
// How long Studio has to call connect() once the socket is opened.
const CONNECT_TIMEOUT_MS = 30_000
const MAX_RETRY_DELAY_MS = 30_000

async function runSession({
  options,
  events,
  openRpc,
  url,
  instanceId,
}: {
  options: ResolvedConnectRunnerOptions
  events: RunnerEvents
  openRpc: OpenRpc
  url: URL
  instanceId: string
}) {
  const { signal, heartbeatInterval, studioUrl, version } = options
  const token = typeof options.token === 'function' ? await options.token() : options.token
  if (signal?.aborted) return { code: 1000, reason: '', connected: false }
  const session: Session = { connected: Promise.withResolvers(), closed: false }
  const runner = new Runner({ options, session, events })
  const rpc = openRpc({ url, token, instanceId, runner })
  signal?.addEventListener('abort', rpc.close, { once: true })
  // Cleared by the heartbeat once Studio calls connect(), which can take a while to load the config.
  let timer: ReturnType<typeof setTimeout> | undefined
  const startDeadline = async (): Promise<void> => {
    await rpc.opened
    if (session.closed || session.info) return
    timer = setTimeout(() => {
      if (session.info) session.closeIfFailed = rpc.close
      else rpc.close()
    }, CONNECT_TIMEOUT_MS)
  }
  void startDeadline()

  // Races each ping against a deadline, so a half-open socket can't hang it forever.
  const heartbeat = async (): Promise<void> => {
    let deadline: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<boolean>((resolve) => (deadline = setTimeout(resolve, PING_TIMEOUT_MS, true)))
    const failed = await Promise.race([
      Promise.resolve(rpc.studio.ping()).then(
        () => false,
        () => true,
      ),
      timedOut,
    ])
    clearTimeout(deadline)
    if (failed) {
      rpc.close()
      return
    }
    if (!session.closed) timer = setTimeout(() => void heartbeat(), heartbeatInterval)
  }

  const onConnected = ({ runner: identity, studioVersion }: RunnerConnectInfo): void => {
    clearTimeout(timer)
    // Connected, so a later failed connect() is Studio's retry, not a missed deadline.
    session.closeIfFailed = undefined
    events.emit(eventName.studioConnected, { url: studioUrl, runner: identity, versions: { studio: studioVersion, kubb: kubbVersion, runner: version } })
    if (!session.closed) timer = setTimeout(() => void heartbeat(), heartbeatInterval)
  }
  const whenConnected = async (): Promise<void> => {
    let info: RunnerConnectInfo
    try {
      info = await session.connected.promise
    } catch {
      // The peer left before the handshake.
      return
    }
    onConnected(info)
  }
  void whenConnected()

  const close = await rpc.closed
  clearTimeout(timer)
  signal?.removeEventListener('abort', rpc.close)
  await endSession({ session, events })

  return { ...close, connected: session.info !== undefined }
}

async function endSession({ session, events }: { session: Session; events: RunnerEvents }): Promise<void> {
  session.closed = true
  session.connected.reject(new Error('The socket closed before Studio called connect()'))
  if (session.active) {
    session.active.abort()
    events.emit(eventName.studioMessage, { level: 'warn', message: 'Canceled the running generation: the connection to Kubb Studio closed' })
  }
  await session.active?.settled
  session.install?.abort()
  await session.install?.settled
}

// Fills in the defaults of `options` for one connection.
function resolveConnectOptions(options: ConnectRunnerOptions): ResolvedConnectRunnerOptions {
  const root = options.root ?? process.cwd()

  return {
    ...options,
    studioUrl: options.studioUrl ?? defaultStudioUrl,
    root,
    runnerType: options.runnerType ?? 'user',
    configFile: path.resolve(root, options.configPath),
    permissions: { ...NO_PERMISSIONS, ...options.permissions },
    maxRetryDelay: options.maxRetryDelay ?? MAX_RETRY_DELAY_MS,
    heartbeatInterval: Math.min(Math.max(options.heartbeatInterval ?? HEARTBEAT_INTERVAL_MS, MIN_HEARTBEAT_INTERVAL_MS), MAX_HEARTBEAT_INTERVAL_MS),
  }
}

export type ConnectionOptions = { options: ConnectRunnerOptions; events: RunnerEvents; openRpc: OpenRpc }

// Throws when Studio closed the socket because it refuses this runner, which no reconnect fixes.
function assertAccepted({ code, reason, studioUrl }: { code: number; reason: string; studioUrl: string }): void {
  if (code === RunnerCloseCode.UNAUTHORIZED) throw new InvalidRunnerTokenError(studioUrl)
  if (code === RunnerCloseCode.INCOMPATIBLE) throw new IncompatibleRunnerError({ studioUrl, detail: reason })
}

async function keepConnected({ options, events, openRpc }: ConnectionOptions): Promise<void> {
  const resolved = resolveConnectOptions(options)
  const { studioUrl, signal, maxRetryDelay } = resolved
  const url = secureUrl({ studioUrl, path: SOCKET_PATH, socket: true })
  // One per call, so a reconnect is the same process to Studio and a restart is a new one.
  const instanceId = randomUUID()
  let attempt = 0

  for (;;) {
    if (signal?.aborted) return
    const { code, reason, connected } = await runSession({ options: resolved, events, openRpc, url, instanceId })
    if (signal?.aborted) return

    // Each of Studio's own close codes is final: it refused this runner, another process took over, or someone stopped it.
    const final = Object.values<number>(RunnerCloseCode).includes(code)
    // Reset only once Studio called connect(), so a socket that opens and closes again backs off.
    if (connected) attempt = 0
    const retryDelayMs = final ? undefined : Math.round(Math.random() * Math.min(1_000 * 2 ** Math.min(attempt++, 16), maxRetryDelay))
    events.emit(eventName.studioDisconnected, { code, reason, retryDelayMs })
    assertAccepted({ code, reason, studioUrl })
    if (retryDelayMs === undefined) return

    await delay(retryDelayMs, undefined, { signal }).catch(() => {})
  }
}

// Starts `serve` and hands its events to the host, which end when it does.
function openConnection(serve: (events: RunnerEvents) => Promise<void>): RunnerConnection {
  const events = new RunnerEvents()
  const serveUntilClosed = async () => {
    try {
      await serve(events)
    } finally {
      events.close()
    }
  }
  const closed = serveUntilClosed()
  // A host can read `events` to the end before it awaits `closed`.
  void settled(closed)

  return { events: events.stream, closed }
}

/**
 * The connection loop with a swappable transport. {@link connectRunner} passes a real WebSocket.
 */
export function runConnection({ options, openRpc }: Omit<ConnectionOptions, 'events'>): RunnerConnection {
  return openConnection((events) => keepConnected({ options, events, openRpc }))
}

/**
 * Connects this project to Kubb Studio and serves its commands until `signal` aborts. Reconnects
 * with jittered backoff. `closed` resolves when another process of the runner takes over or someone stops it from Studio,
 * and rejects with {@link InvalidRunnerTokenError} so the host can pair again, or {@link IncompatibleRunnerError}.
 *
 * @example
 * ```ts
 * const runner = connectRunner({ token, configPath: 'kubb.config.ts', loadConfigs, version: '1.0.0', signal })
 * for await (const event of runner.events) {
 *   if (event.type === eventName.studioConnected) console.log(`Connected as ${event.data.runner.slug}`)
 * }
 * await runner.closed
 * ```
 */
export function connectRunner(options: ConnectRunnerOptions): RunnerConnection {
  return runConnection({ options, openRpc: createWebSocketRpc })
}

/**
 * Serves this project's runner commands to one peer over `transport` until it closes or `signal` aborts, with no
 * pairing, token, heartbeat or reconnect. The peer calls `connect()` first, as Studio does.
 */
export function serveRunner(options: ServeRunnerOptions): RunnerConnection {
  return openConnection((events) => servePeer({ options, events }))
}

async function servePeer({ options: { transport, signal, ...options }, events }: { options: ServeRunnerOptions; events: RunnerEvents }): Promise<void> {
  if (signal?.aborted) return
  const root = options.root ?? process.cwd()
  const session: Session = { connected: Promise.withResolvers(), closed: false }
  // Nothing here waits for the handshake, so its rejection when the peer leaves first is expected.
  void settled(session.connected.promise)
  const runner = new Runner({
    session,
    events,
    options: {
      ...options,
      root,
      runnerType: options.runnerType ?? 'user',
      configFile: path.resolve(root, options.configPath),
      permissions: { ...NO_PERMISSIONS, ...options.permissions },
    },
  })
  const peer = new RpcSession(transport, runner).getRemoteMain()
  const closed = Promise.withResolvers<void>()
  // Disposing the main stub shuts the session down, which aborts the transport.
  const stop = () => peer[Symbol.dispose]()
  peer.onRpcBroken(() => closed.resolve())
  signal?.addEventListener('abort', stop, { once: true })

  await closed.promise
  signal?.removeEventListener('abort', stop)
  await endSession({ session, events })
}
