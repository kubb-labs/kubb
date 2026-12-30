import { createEventQueue } from '@internals/utils'
import { isLossy, type KubbEvent, registerEventNames, type Run } from '@kubb/core'
import type { RunnerPermission } from './protocol.ts'

export type StudioConnectedContext = {
  url: string
  runner: { slug: string }
  /**
   * The Studio, runtime, and host versions, so a host can show a mismatch.
   */
  versions: { studio: string; kubb: string; runner: string }
}

/**
 * The payload of each event about the connection to Kubb Studio.
 */
export type StudioEventPayloads = {
  /**
   * Sent after each handshake, including reconnects.
   */
  'studio:connected': StudioConnectedContext
  /**
   * The connection ended. `retryDelayMs` is the wait before the next try, left out when Kubb does not connect again.
   */
  'studio:disconnected': { code: number; reason: string; retryDelayMs?: number }
  /**
   * A finished request of Studio. `message` says what it did, such as `applied 2/3 edits to kubb.config.ts`.
   */
  'studio:request:done': {
    request: 'generate' | 'build' | 'saveConfig' | 'installExtension' | 'updateExtensions' | 'removeExtension' | 'readFiles' | 'readInput' | 'readDocument'
    message: string
    /**
     * The Studio user who sent the request, when Studio names one.
     */
    requestedBy?: string
    /**
     * Only a generation or a build that failed sends its problems first, as `kubb:diagnostic` events.
     */
    status: 'success' | 'failed'
  }
  /**
   * A refused or ignored request, with the missing permission so the host can add a remedy, or an error outside a run.
   */
  'studio:message': { level: 'warn' | 'error'; message: string; permission?: RunnerPermission }
}

const studioEventNames = {
  studioConnected: 'studio:connected',
  studioDisconnected: 'studio:disconnected',
  studioRequestDone: 'studio:request:done',
  studioMessage: 'studio:message',
} as const satisfies Record<string, keyof StudioEventPayloads>

type StudioEventNames = typeof studioEventNames

registerEventNames(studioEventNames)

declare global {
  namespace Kubb {
    interface EventNameRegistry extends StudioEventNames {}
  }
}

/**
 * Reports the end of a request of Studio to the host.
 */
export type EndRequest = (end: StudioEventPayloads['studio:request:done']) => Promise<void>

/**
 * An event about the connection to Kubb Studio. It belongs to no run, so it carries no run id.
 */
export type StudioEvent = {
  [TType in keyof StudioEventPayloads]: { type: TType; data: StudioEventPayloads[TType]; timestamp: number }
}[keyof StudioEventPayloads]

/**
 * What `runner.events` yields: the events of every run, and the events of the connection itself.
 */
export type RunnerEvent = KubbEvent | StudioEvent

/**
 * A running connection. `events` is for one reader and ends with the connection. `closed` settles then, and rejects
 * with the reason when Kubb Studio refused the runner.
 */
export type RunnerConnection = { events: AsyncIterable<RunnerEvent>; closed: Promise<void> }

class RunnerEvents {
  readonly #queue = createEventQueue<RunnerEvent>({ isLossy: (event) => 'run' in event && isLossy(event) })

  get stream(): ReadableStream<RunnerEvent> {
    return this.#queue.stream
  }

  emit<TType extends keyof StudioEventPayloads>(type: TType, data: StudioEventPayloads[TType]): void {
    // A field without a value is left out, so an event equals what its JSON reads back as.
    const fields = Object.entries(data).filter(([, value]) => value !== undefined)
    this.#queue.push({ type, data: Object.fromEntries(fields), timestamp: Date.now() } as StudioEvent)
  }

  /**
   * Sends the events of `run` to the host, and returns them as the stream that Studio reads. Neither reader slows the
   * other or the build down. The stream rejects when `result` does, and ends at once when the run is canceled.
   */
  relay({ run, result }: { run: Run; result: Promise<unknown> }): ReadableStream<KubbEvent> {
    const studio = createEventQueue<KubbEvent>({ isLossy })
    const relayed = async () => {
      for await (const event of run.events) {
        studio.push(event)
        this.#queue.push(event)
      }
      await result
    }
    relayed().then(
      () => studio.close(),
      (error: unknown) => studio.fail(error),
    )
    run.signal.addEventListener('abort', () => studio.fail())

    return studio.stream
  }

  close(): void {
    this.#queue.close()
  }
}

export type { RunnerEvents }

/**
 * The events of one connection, for its host. A host that never reads them costs no more than one full queue.
 *
 * @example
 * ```ts
 * import { eventName } from '@kubb/core'
 *
 * const events = createRunnerEvents()
 * events.emit(eventName.studioDisconnected, { code: 1006, reason: '', retryDelayMs: 500 })
 * const stream = events.relay({ run, result })
 * ```
 */
export function createRunnerEvents(): RunnerEvents {
  return new RunnerEvents()
}
