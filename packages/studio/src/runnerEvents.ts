import { createEventQueue } from '@internals/utils'
import { createRun, isLossy, type KubbEvent, type Run } from '@kubb/core'
import type { RunnerConnectInfo, RunnerPermission } from './protocol.ts'

export type StudioConnectedContext = RunnerConnectInfo & {
  url: string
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
  'studio:disconnected': { code: number; reason: string }
  'studio:reconnecting': { delayMs: number }
  /**
   * A finished request of Studio. `info` says what it did, such as `applied 2/3 edits to kubb.config.ts`.
   */
  'studio:request:end': {
    request: 'generate' | 'build' | 'saveConfig' | 'installExtension' | 'updateExtensions' | 'removeExtension' | 'readFiles' | 'readInput' | 'readDocument'
    info: string
    /**
     * The Studio user who sent the request, when Studio names one.
     */
    requestedBy?: string
    /**
     * Only a generation or a build that failed sends its problems first, as `kubb:diagnostic` or `kubb:message` events.
     */
    success: boolean
  }
  /**
   * A refused or ignored request, with the missing permission so the host can add a remedy, or an error outside a run.
   */
  'studio:message': { level: 'warn' | 'error'; message: string; permission?: RunnerPermission }
}

/**
 * Reports the end of a request of Studio to the host.
 */
export type EndRequest = (end: StudioEventPayloads['studio:request:end']) => Promise<void>

/**
 * An event about the connection to Kubb Studio. It belongs to no run, so it carries no run id and no `seq`.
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

export type RunRelayOptions = { runId: string; debug: boolean; forward: (event: KubbEvent) => void }

/**
 * One run for Studio. Its events go to `stream`, which Studio reads, and to the host. Neither reader slows the other
 * or the build down.
 */
class RunRelay {
  readonly run: Run
  readonly #stream = createEventQueue<KubbEvent>({ isLossy })
  readonly #relayed: Promise<void>

  constructor({ runId, debug, forward }: RunRelayOptions) {
    this.run = createRun({ id: runId, debug })
    this.#relayed = this.#relay(forward)
  }

  get stream(): ReadableStream<KubbEvent> {
    return this.#stream.stream
  }

  async #relay(forward: RunRelayOptions['forward']): Promise<void> {
    try {
      for await (const event of this.run.events) {
        this.#stream.push(event)
        forward(event)
      }
    } catch (error) {
      // The run dropped its events, so Studio's reader hears about it and the build goes on.
      this.#stream.fail(error)
    }
  }

  /**
   * Ends the run and the stream after the events already sent. With an `error`, the stream rejects with it instead.
   */
  async close(error?: unknown): Promise<void> {
    this.run.close()
    await this.#relayed
    if (error) this.#stream.fail(error)
    this.#stream.close()
  }

  /**
   * Stops the build and drops what Studio did not read yet.
   */
  cancel(reason: Error): void {
    this.run.cancel(reason)
    this.#stream.fail()
  }
}

export type { RunRelay }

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

  startRun({ runId, debug }: { runId: string; debug: boolean }): RunRelay {
    return new RunRelay({ runId, debug, forward: (event) => this.#queue.push(event) })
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
 * const events = createRunnerEvents()
 * events.emit('studio:reconnecting', { delayMs: 500 })
 * const { run, stream } = events.startRun({ runId: 'run-1', debug: false })
 * ```
 */
export function createRunnerEvents(): RunnerEvents {
  return new RunnerEvents()
}
