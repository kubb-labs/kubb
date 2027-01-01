import { EventQueue } from '@internals/utils'
import { isLossy, type KubbEvent, type Run, type RunEvent } from '@kubb/core'
import type { RunnerPermission } from '../protocol.ts'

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
  'studio:disconnected': { code: number; reason: string; retryDelayMs?: number | undefined }
  /**
   * A finished request of Studio. `message` says what it did, such as `applied 2/3 edits to kubb.config.ts`.
   */
  'studio:request:done': {
    request: 'generate' | 'build' | 'saveConfig' | 'installExtension' | 'updateExtensions' | 'removeExtension' | 'readFiles' | 'readInput' | 'readDocument'
    message: string
    /**
     * The Studio user who sent the request, when Studio names one.
     */
    requestedBy?: string | undefined
    /**
     * Only a generation or a build that failed sends its problems first, as `kubb:diagnostic` events.
     */
    status: 'success' | 'failed'
  }
  /**
   * A refused or ignored request, with the missing permission so the host can add a remedy, or an error outside a run.
   */
  'studio:message': { level: 'warn' | 'error'; message: string; permission?: RunnerPermission | undefined }
}

/**
 * The name of each {@link StudioEvent}, to compare `event.type` with. `eventName` of `@kubb/core` has those of a run.
 *
 * @example
 * `if (event.type === studioEventName.connected) console.log(event.data.runner.slug)`
 */
export const studioEventName = {
  connected: 'studio:connected',
  disconnected: 'studio:disconnected',
  requestDone: 'studio:request:done',
  message: 'studio:message',
} as const satisfies Record<string, keyof StudioEventPayloads>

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
export type RunnerEvent = RunEvent | StudioEvent

/**
 * A running connection. `events` is for one reader and ends with the connection. `closed` settles then, and rejects
 * with the reason when Kubb Studio refused the runner.
 */
export type RunnerConnection = { events: AsyncIterable<RunnerEvent>; closed: Promise<void> }

/**
 * The events of one connection, for its host. A host that never reads them costs no more than one full queue.
 *
 * @example
 * ```ts
 * const events = new RunnerEvents()
 * events.emit(studioEventName.disconnected, { code: 1006, reason: '', retryDelayMs: 500 })
 * const stream = events.relay({ run, result })
 * ```
 */
export class RunnerEvents {
  readonly #queue = new EventQueue<RunnerEvent>({ isLossy: (event) => 'run' in event && isLossy(event) })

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
    const studio = new EventQueue<KubbEvent>({ isLossy })
    const relay = async () => {
      try {
        for await (const event of run.events) {
          studio.push(event)
          this.#queue.push(event)
        }
        await result
        studio.close()
      } catch (error) {
        studio.fail(error)
      }
    }
    void relay()
    run.signal.addEventListener('abort', () => studio.fail())

    return studio.stream
  }

  close(): void {
    this.#queue.close()
  }
}
