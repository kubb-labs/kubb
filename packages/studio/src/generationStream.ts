import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { getInputPath, positionInSpec } from '@internals/shared'
import { read } from '@internals/utils'
import { type Adapter, type Config, type Diagnostic, type DiagnosticPosition, getInputKind, type Hookable, type KubbHooks } from '@kubb/core'
import { type GenerationEvent, type GenerationEventPayloads, type GenerationEventType, generationEventTypes } from './protocol.ts'
import { relativeStoragePath } from './generations.ts'

/** How each published hook's context becomes its wire payload; a hook without a projection fails to compile. */
type Projections = { [Type in GenerationEventType]: (...args: KubbHooks[Type]) => GenerationEventPayloads[Type] }

const MAX_QUEUED_EVENTS = 1_024
const RESERVED_EVENTS = 64
export type GenerationStreamOptions = {
  hooks: Hookable<KubbHooks>
  runId: string
  debug?: boolean
}

const isDiscardable = (type: GenerationEventType) => type === 'kubb:files:processing:update' || type === 'kubb:info' || type === 'kubb:success'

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

function createProjections({
  debug,
  root,
  positions,
}: {
  debug: boolean
  root: () => string
  positions: WeakMap<Diagnostic, DiagnosticPosition>
}): Projections {
  // Stacks hold local paths and source lines, so they are sent only with `debug`.
  // Every text a plugin or child process wrote reaches the Studio UI, so terminal escape codes are stripped from all of them.
  const stackOf = (error: Error | undefined) => (debug && error?.stack ? stripVTControlCharacters(error.stack) : undefined)
  return {
    'kubb:plugin:start': ({ plugin }) => [{ plugin: { name: plugin.name } }],
    'kubb:plugin:end': ({ plugin, duration, success }) => [{ plugin: { name: plugin.name }, duration, success }],
    'kubb:build:start': ({ config, adapter }) => [{ config: { name: config.name }, adapter: { name: adapter.name } }],
    'kubb:build:end': ({ files, config, outputDir }) => [
      { files: files.map((file) => ({ path: relativeStoragePath({ root: config.root, filePath: file.path }), name: file.name })), outputDir },
    ],
    'kubb:files:processing:start': ({ files }) => [{ total: files.length }],
    'kubb:files:processing:update': ({ files }) => [
      {
        files: files.map(({ file, processed, total, percentage }) => ({
          file: relativeStoragePath({ root: root(), filePath: file.path }),
          processed,
          total,
          percentage,
        })),
      },
    ],
    'kubb:files:processing:end': ({ files }) => [{ total: files.length }],
    'kubb:info': ({ message, info }) => [{ message: stripVTControlCharacters(message), info }],
    'kubb:success': ({ message, info }) => [{ message: stripVTControlCharacters(message), info }],
    'kubb:warn': ({ message, info }) => [{ message: stripVTControlCharacters(message), info }],
    'kubb:error': ({ error }) => [{ message: stripVTControlCharacters(error.message), stack: stackOf(error) }],
    'kubb:diagnostic': ({ diagnostic }) => [
      {
        code: diagnostic.code,
        message: stripVTControlCharacters(diagnostic.message),
        severity: diagnostic.severity,
        location: 'location' in diagnostic ? diagnostic.location : undefined,
        help: 'help' in diagnostic && diagnostic.help !== undefined ? stripVTControlCharacters(diagnostic.help) : undefined,
        plugin: 'plugin' in diagnostic ? diagnostic.plugin : undefined,
        stack: 'cause' in diagnostic ? stackOf(diagnostic.cause) : undefined,
        position: positions.get(diagnostic),
      },
    ],
    'kubb:generation:start': ({ config }) => [{ name: config.name, plugins: config.plugins.length }],
    'kubb:generation:end': () => [],
    'kubb:generation:summary': ({ duration, fileCount, failedPlugins, status }) => [{ duration, fileCount, failedPlugins, status }],
    'kubb:lifecycle:start': () => [],
    'kubb:lifecycle:end': () => [],
    'kubb:format:start': () => [],
    'kubb:format:end': () => [],
    'kubb:lint:start': () => [],
    'kubb:lint:end': () => [],
    'kubb:hooks:start': () => [],
    'kubb:hooks:end': () => [],
    'kubb:hook:start': ({ id, command, args }) => [{ id, command, args: args ? [...args] : undefined }],
    'kubb:hook:line': ({ id, line }) => [{ id, line: stripVTControlCharacters(line) }],
    'kubb:hook:end': ({ id, command, args, success, error }) => [
      {
        id,
        command,
        args: args ? [...args] : undefined,
        success,
        error: error ? { message: stripVTControlCharacters(error.message), stack: stackOf(error) } : undefined,
      },
    ],
  }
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
  readonly stream: ReadableStream<GenerationEvent>
  readonly #hooks: Hookable<KubbHooks>
  readonly #runId: string
  readonly #projections: Projections
  readonly #unhooks: Array<() => void> = []
  #controller!: ReadableStreamDefaultController<GenerationEvent>
  #root = ''
  #closed = false
  #config: Config | undefined
  #spec: Promise<Spec | undefined> | undefined
  readonly #positions = new WeakMap<Diagnostic, DiagnosticPosition>()

  constructor({ hooks, runId, debug = false }: GenerationStreamOptions) {
    this.#hooks = hooks
    this.#runId = runId
    this.#projections = createProjections({ debug, root: () => this.#root, positions: this.#positions })
    this.stream = new ReadableStream<GenerationEvent>(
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

    // Paths in `kubb:files:processing:update` are made relative to the root the build announced.
    this.#on({
      name: 'kubb:build:start',
      handler: ({ config }) => {
        this.#root = config.root
      },
    })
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
    for (const type of generationEventTypes) this.#forward(type)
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

  #emit<Type extends GenerationEventType>({ type, data }: { type: Type; data: GenerationEventPayloads[Type] }): void {
    if (this.#closed) return
    const controller = this.#controller
    const event = { run: { id: this.#runId }, type, data, version: 1 as const, timestamp: Date.now() } as unknown as GenerationEvent
    if (controller.desiredSize! <= RESERVED_EVENTS && isDiscardable(type)) return
    if (controller.desiredSize! <= 0) {
      this.fail(new Error(`Generation event stream exceeded ${MAX_QUEUED_EVENTS} queued events`))
      return
    }
    controller.enqueue(event)
  }

  #forward<Type extends GenerationEventType>(type: Type): void {
    this.#on({
      name: type,
      handler: (...args: KubbHooks[Type]) => {
        this.#emit({ type, data: this.#projections[type](...args) })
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
