import { type Hookable, type KubbHooks } from '@kubb/core'
import { newWebSocketRpcSession } from 'capnweb'
import { version as kubbVersion } from '../package.json'
import type { ResolvedConnectAgentOptions } from './connect.ts'
import { AGENT_INSTANCE_HEADER, type AgentApi, type AgentConnectInfo, type StudioApi } from './protocol.ts'

const PING_TIMEOUT_MS = 10_000
// How long Studio has to call connect() once the socket is opened.
const CONNECT_TIMEOUT_MS = 30_000
const OPEN_TIMEOUT_MS = 5_000

export type Rpc = { studio: StudioApi; opened: Promise<void>; closed: Promise<{ code: number; reason: string }>; close: () => void }

// Tests swap in an in-process pair.
export type OpenRpc = (input: { url: URL; token: string; instanceId: string; agent: AgentApi }) => Rpc

/** The state of one socket, shared by the agent's commands and the connection loop. */
export type Session = {
  info?: AgentConnectInfo
  connected: PromiseWithResolvers<AgentConnectInfo>
  // Set once the connect deadline passed during a pending connect(), which closes the socket if it fails.
  closeIfFailed?: () => void
  closed: boolean
  active?: { jobId: string; abort: () => void; settled: Promise<void> }
  install?: { abort: () => void; settled: Promise<void> }
  saving?: boolean
}

/** The agent a session serves: the commands Studio calls, plus the cleanup once the socket closes. */
export type SessionAgent = AgentApi & { clear: () => Promise<void> }

// A throwing host listener must not break the connection.
export function emit<TName extends keyof KubbHooks & string>(hooks: Hookable<KubbHooks>, name: TName, ...args: KubbHooks[TName]): Promise<void> {
  return Promise.resolve(hooks.callHook(name, ...args)).catch(() => {})
}

export const openWebSocketRpc: OpenRpc = ({ url, token, instanceId, agent }) => {
  // Node's `WebSocket` takes undici's `headers` option, which the DOM typing leaves out.
  const NodeWebSocket = WebSocket as unknown as new (url: URL, init: { headers: Record<string, string> }) => WebSocket
  const socket = new NodeWebSocket(url, { headers: { Authorization: `Bearer ${token}`, [AGENT_INSTANCE_HEADER]: instanceId } })
  const timer = setTimeout(() => socket.close(3008, 'Connection timeout'), OPEN_TIMEOUT_MS)
  const opened = new Promise<void>((resolve) => {
    socket.addEventListener(
      'open',
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })

  const closed = new Promise<Awaited<Rpc['closed']>>((resolve) => {
    socket.addEventListener('close', ({ code, reason }) => resolve({ code, reason }), { once: true })
    // Node fires only `error` when the handshake itself fails.
    socket.addEventListener('error', () => {
      if (socket.readyState !== WebSocket.OPEN) resolve({ code: 1006, reason: '' })
    })
  }).finally(() => clearTimeout(timer))

  const studio = newWebSocketRpcSession<StudioApi>(socket, agent)
  studio.onRpcBroken(() => socket.close())

  return {
    studio,
    opened,
    closed,
    close: () => {
      studio[Symbol.dispose]()
      socket.close()
    },
  }
}

/**
 * Opens one socket, serves the agent that `createAgent` returns until the socket closes, then stops its work.
 */
export async function runSession({
  options,
  openRpc,
  url,
  instanceId,
  createAgent,
}: {
  options: ResolvedConnectAgentOptions
  openRpc: OpenRpc
  url: URL
  instanceId: string
  createAgent: (session: Session) => SessionAgent
}) {
  const { hooks, signal, heartbeatInterval, studioUrl, version } = options
  const token = typeof options.token === 'function' ? await options.token() : options.token
  if (signal?.aborted) return { code: 1000, reason: '', connected: false }
  const session: Session = { connected: Promise.withResolvers(), closed: false }
  const agent = createAgent(session)
  const rpc = openRpc({ url, token, instanceId, agent })
  signal?.addEventListener('abort', rpc.close, { once: true })
  // Cleared by the heartbeat once Studio calls connect(), which can take a while to load the config.
  let timer: ReturnType<typeof setTimeout> | undefined
  void rpc.opened.then(() => {
    if (session.closed || session.info) return
    timer = setTimeout(() => {
      if (session.info) session.closeIfFailed = rpc.close
      else rpc.close()
    }, CONNECT_TIMEOUT_MS)
  })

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
    if (failed) return rpc.close()
    if (!session.closed) timer = setTimeout(heartbeat, heartbeatInterval)
  }

  void session.connected.promise.then(
    async (info) => {
      clearTimeout(timer)
      // Connected, so a later failed connect() is Studio's retry, not a missed deadline.
      session.closeIfFailed = undefined
      await emit(hooks, 'studio:connected', { ...info, url: studioUrl, versions: { studio: info.studioVersion, kubb: kubbVersion, agent: version } })
      if (!session.closed) timer = setTimeout(heartbeat, heartbeatInterval)
    },
    () => {},
  )

  const close = await rpc.closed
  session.closed = true
  clearTimeout(timer)
  signal?.removeEventListener('abort', rpc.close)
  session.connected.reject(new Error('The socket closed before Studio called connect()'))
  // Captured and aborted before the warning, so a slow listener neither keeps the run going nor
  // sees it finish and clear `session.active` first.
  const active = session.active
  if (active) {
    active.abort()
    await emit(hooks, 'studio:warn', { message: 'Canceled the running generation: the connection to Kubb Studio closed' })
  }
  await active?.settled
  session.install?.abort()
  await session.install?.settled
  await agent.clear()

  return { ...close, connected: session.info !== undefined }
}
