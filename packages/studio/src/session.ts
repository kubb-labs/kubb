import type { Hookable, KubbHooks } from '@kubb/core'
import { newWebSocketRpcSession, type RpcStub } from 'capnweb'
import { RUNNER_INSTANCE_HEADER, type RunnerApi, type RunnerConnectInfo, type StudioApi } from './protocol.ts'

const OPEN_TIMEOUT_MS = 5_000

export type Rpc = { studio: StudioApi; opened: Promise<void>; closed: Promise<{ code: number; reason: string }>; close: () => void }

// Tests swap in an in-process pair.
export type OpenRpc = (input: { url: URL; token: string; instanceId: string; runner: RunnerApi }) => Rpc

/**
 * The state of one socket, shared by the runner's commands and the connection loop.
 */
export type Session = {
  info?: RunnerConnectInfo
  connected: PromiseWithResolvers<RunnerConnectInfo>
  // Set once the connect deadline passed during a pending connect(), which closes the socket if it fails.
  closeIfFailed?: () => void
  closed: boolean
  active?: { runId: string; abort: () => void; settled: Promise<void> }
  install?: { abort: () => void; settled: Promise<void> }
  saving?: boolean
}

// A throwing host listener must not break the connection.
export function emit<TName extends keyof KubbHooks & string>(hooks: Hookable<KubbHooks>, name: TName, ...args: KubbHooks[TName]): Promise<void> {
  return Promise.resolve(hooks.callHook(name, ...args)).catch(() => {})
}

class WebSocketRpc implements Rpc {
  readonly studio: RpcStub<StudioApi>
  readonly opened: Promise<void>
  readonly closed: Rpc['closed']
  readonly #socket: WebSocket
  readonly #openTimer: ReturnType<typeof setTimeout>

  constructor({ url, token, instanceId, runner }: Parameters<OpenRpc>[0]) {
    // Node's `WebSocket` takes undici's `headers` option, which the DOM typing leaves out.
    const NodeWebSocket = WebSocket as unknown as new (url: URL, init: { headers: Record<string, string> }) => WebSocket
    const socket = new NodeWebSocket(url, { headers: { Authorization: `Bearer ${token}`, [RUNNER_INSTANCE_HEADER]: instanceId } })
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

    this.studio = newWebSocketRpcSession<StudioApi>(socket, runner)
    this.studio.onRpcBroken(() => socket.close())
  }

  // An arrow field, so callers can pass `rpc.close` as an abort listener or a callback.
  readonly close = (): void => {
    this.studio[Symbol.dispose]()
    this.#socket.close()
  }
}

/**
 * Opens the WebSocket session `connectRunner` uses.
 */
export function createWebSocketRpc(input: Parameters<OpenRpc>[0]): Rpc {
  return new WebSocketRpc(input)
}
