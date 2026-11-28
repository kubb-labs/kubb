import { type Hookable, type KubbHooks } from '@kubb/core'
import { newWebSocketRpcSession, type RpcStub } from 'capnweb'
import { AGENT_INSTANCE_HEADER, type AgentApi, type AgentConnectInfo, type StudioApi } from './protocol.ts'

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

// A throwing host listener must not break the connection.
export function emit<TName extends keyof KubbHooks & string>(hooks: Hookable<KubbHooks>, name: TName, ...args: KubbHooks[TName]): Promise<void> {
  return Promise.resolve(hooks.callHook(name, ...args)).catch(() => {})
}

type WebSocketRpcInput = Parameters<OpenRpc>[0]

/**
 * One Cap'n Web session over a WebSocket to Studio. The socket closes when it does not open within a few seconds.
 */
export class WebSocketRpc implements Rpc {
  readonly studio: RpcStub<StudioApi>
  readonly opened: Promise<void>
  readonly closed: Rpc['closed']
  readonly #socket: WebSocket
  readonly #openTimer: ReturnType<typeof setTimeout>

  constructor({ url, token, instanceId, agent }: WebSocketRpcInput) {
    // Node's `WebSocket` takes undici's `headers` option, which the DOM typing leaves out.
    const NodeWebSocket = WebSocket as unknown as new (url: URL, init: { headers: Record<string, string> }) => WebSocket
    const socket = new NodeWebSocket(url, { headers: { Authorization: `Bearer ${token}`, [AGENT_INSTANCE_HEADER]: instanceId } })
    this.#socket = socket
    this.#openTimer = setTimeout(() => socket.close(3008, 'Connection timeout'), OPEN_TIMEOUT_MS)
    this.opened = new Promise<void>((resolve) => {
      socket.addEventListener(
        'open',
        () => {
          clearTimeout(this.#openTimer)
          resolve()
        },
        { once: true },
      )
    })

    this.closed = new Promise<Awaited<Rpc['closed']>>((resolve) => {
      socket.addEventListener('close', ({ code, reason }) => resolve({ code, reason }), { once: true })
      // Node fires only `error` when the handshake itself fails.
      socket.addEventListener('error', () => {
        if (socket.readyState !== WebSocket.OPEN) resolve({ code: 1006, reason: '' })
      })
    }).finally(() => clearTimeout(this.#openTimer))

    this.studio = newWebSocketRpcSession<StudioApi>(socket, agent)
    this.studio.onRpcBroken(() => socket.close())
  }

  // An arrow field, so callers can pass `rpc.close` as an abort listener or a callback.
  readonly close = (): void => {
    this.studio[Symbol.dispose]()
    this.#socket.close()
  }
}

/** Opens the WebSocket session `connectAgent` uses. Matches {@link OpenRpc}. */
export function createWebSocketRpc(input: WebSocketRpcInput): WebSocketRpc {
  return new WebSocketRpc(input)
}
