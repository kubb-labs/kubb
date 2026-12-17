import path from 'node:path'
import { createEventSerializer, type EventSerializer, getInputPath, positionInSpec } from '@internals/shared'
import { read } from '@internals/utils'
import { type Adapter, type Config, type Diagnostic, type DiagnosticPosition, getInputKind, type Hookable, type KubbHooks } from '@kubb/core'
import { version as kubbVersion } from '../package.json'
import { type DeprecatedGenerationEvent, type GenerationEvent, type GenerationHookType, generationHookTypes } from './protocol.ts'

const MAX_QUEUED_EVENTS = 1_024
const RESERVED_EVENTS = 64
export type GenerationStreamOptions = {
  hooks: Hookable<KubbHooks>
  runId: string
  debug?: boolean
  /**
   * The names the events go out under. Version 1 sends the deprecated names, one per hook, which every Kubb Studio
   * reads. Version 2 sends the names in `currentGenerationEventTypes`, which a Kubb Studio on an older `@kubb/studio` drops.
   *
   * @default 1
   */
  eventVersion?: 1 | 2
}

const isDiscardable = (type: GenerationHookType) => type === 'kubb:files:processing:update' || type === 'kubb:info' || type === 'kubb:success'

type Spec = { adapter: Adapter; source: string; file: string }

/**
 * The local spec file of `config`, with its path relative to `config.root`. `undefined` for a URL, inline data, an
 * adapter that cannot locate, or a file outside the root, whose path stays on the runner.
 */
async function readSpec(config: Config): Promise<Spec | undefined> {
  const input = getInputPath(config)
  if (!input || !config.adapter?.locate || getInputKind(input) !== 'file') return undefined
  const absolute = path.resolve(config.root, input)
  const file = path.relative(config.root, absolute)
  if (file.startsWith('..') || path.isAbsolute(file)) return undefined
  const source = await read(absolute).catch(() => undefined)
  return source === undefined ? undefined : { adapter: config.adapter, source, file: file.split(path.sep).join('/') }
}

/**
 * Forwards selected Kubb lifecycle events to a native Cap'n Web stream.
 *
 * @example
 * ```ts
 * const generation = createGenerationStream({ hooks, runId })
 * await generation.close()
 * ```
 */
export class GenerationStream {
  readonly stream: ReadableStream<GenerationEvent | DeprecatedGenerationEvent>
  readonly #hooks: Hookable<KubbHooks>
  readonly #runId: string
  readonly #eventVersion: 1 | 2
  readonly #serializer: EventSerializer
  readonly #unhooks: Array<() => void> = []
  #controller!: ReadableStreamDefaultController<GenerationEvent | DeprecatedGenerationEvent>
  #closed = false
  #config: Config | undefined
  #spec: Promise<Spec | undefined> | undefined
  readonly #positions = new WeakMap<Diagnostic, DiagnosticPosition>()

  constructor({ hooks, runId, debug = false, eventVersion = 1 }: GenerationStreamOptions) {
    this.#hooks = hooks
    this.#runId = runId
    this.#eventVersion = eventVersion
    this.#serializer = createEventSerializer({ debug, diagnosticPositions: this.#positions, kubbVersion })
    this.stream = new ReadableStream<GenerationEvent | DeprecatedGenerationEvent>(
      {
        start: (value) => {
          this.#controller = value
        },
        cancel: () => {
          this.#closed = true
          this.#detach()
        },
      },
      { highWaterMark: MAX_QUEUED_EVENTS },
    )

    this.#on({
      name: 'kubb:generation:start',
      handler: ({ config }) => {
        this.#config = config
        this.#spec = undefined
      },
    })
    // Registered before the forwarding listener, which runs after it and sends the position with the diagnostic.
    this.#on({
      name: 'kubb:diagnostic',
      handler: async ({ diagnostic }) => {
        const position = await this.#locate(diagnostic)
        if (position) this.#positions.set(diagnostic, position)
      },
    })
    for (const type of generationHookTypes) this.#forward(type)
  }

  /** Where `diagnostic` sits in the spec. The spec is read once per generation, on the first diagnostic with a location. */
  async #locate(diagnostic: Diagnostic): Promise<DiagnosticPosition | undefined> {
    if (!this.#config || !('location' in diagnostic) || !diagnostic.location) return undefined
    this.#spec ??= readSpec(this.#config)
    const spec = await this.#spec
    if (!spec) return undefined
    const position = positionInSpec({ adapter: spec.adapter, source: spec.source, location: diagnostic.location })
    return position && { file: spec.file, line: position.line, column: position.column }
  }

  // Keeps the remover of each listener, so one generation's listeners come off the session emitter when it ends.
  #on<TName extends keyof KubbHooks & string>({ name, handler }: { name: TName; handler: (...args: KubbHooks[TName]) => unknown }): void {
    this.#unhooks.push(this.#hooks.hook(name, handler))
  }

  // The event of one hook call under the names of this stream's version, or `null` when version 2 sends none for it.
  #toEvent<TType extends GenerationHookType>({ type, args }: { type: TType; args: KubbHooks[TType] }): { type: string; data: unknown } | null {
    if (this.#eventVersion === 2) return this.#serializer.toEvent({ type, args })

    return { type, data: this.#serializer.serialize({ type, args }) }
  }

  #emit<TType extends GenerationHookType>({ type, args }: { type: TType; args: KubbHooks[TType] }): void {
    if (this.#closed) return
    const controller = this.#controller
    const payload = this.#toEvent({ type, args })
    if (!payload) return
    if (controller.desiredSize! <= RESERVED_EVENTS && isDiscardable(type)) return
    if (controller.desiredSize! <= 0) {
      this.fail(new Error(`Generation event stream exceeded ${MAX_QUEUED_EVENTS} queued events`))
      return
    }
    controller.enqueue({ run: { id: this.#runId }, ...payload, version: this.#eventVersion, timestamp: Date.now() } as
      | GenerationEvent
      | DeprecatedGenerationEvent)
  }

  #forward<TType extends GenerationHookType>(type: TType): void {
    this.#on({
      name: type,
      handler: (...args: KubbHooks[TType]) => {
        this.#emit({ type, args })
        // Generators render in memory without awaiting I/O, so the socket only sends once the event loop gets a turn.
        if (!isDiscardable(type)) return new Promise<void>((resolve) => setImmediate(resolve))
      },
    })
  }

  // Safe to call twice.
  #detach(): void {
    for (const unhook of this.#unhooks) unhook()
    this.#unhooks.length = 0
  }

  async close(): Promise<void> {
    if (this.#closed) return
    this.#closed = true
    this.#detach()
    this.#controller.close()
  }

  fail(error?: unknown): void {
    this.#detach()
    if (this.#closed) return
    this.#closed = true
    this.#controller.error(error)
  }
}

export function createGenerationStream(options: GenerationStreamOptions): GenerationStream {
  return new GenerationStream(options)
}
