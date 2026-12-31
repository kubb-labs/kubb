import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { FileNode } from '@kubb/ast'
import { createRootPattern, EventQueue, isRecord, redactUrls, toError } from '@internals/utils'
import type { Diagnostic, ProblemDiagnostic } from '../diagnostics/diagnostics.ts'
import { eventName, isLossy, type KubbEvent, type KubbEventInput } from './events.ts'
import type { FinishedCommand } from '../output/run-command.ts'
import type { Config } from '../config/config.ts'
import type { Adapter } from '../extension/adapter.ts'

export type EventSources = {
  'kubb:run:start': Config
  'kubb:diagnostic': ProblemDiagnostic
  'kubb:action:done': FinishedCommand
  'kubb:run:done': { config: Config; diagnostics: Array<Diagnostic> }
}

export type EventSource = EventSources[keyof EventSources]

const sourcesKey = Symbol.for('kubb.events.sources')

type SourcesHost = typeof globalThis & { [sourcesKey]?: WeakMap<KubbEvent, EventSource> }

// On `globalThis`, so a host reads the source of an event that another copy of `@kubb/core` emitted.
const sourcesHost = globalThis as SourcesHost
const sources: WeakMap<KubbEvent, EventSource> = sourcesHost[sourcesKey] ?? new WeakMap()
sourcesHost[sourcesKey] = sources

// The fields that hold text a plugin, a tool, or a person wrote.
const TEXT_FIELDS = new Set(['message', 'line', 'title', 'help', 'input', 'command', 'args'])

export type KubbPluginsStartContext = {
  /**
   * Resolved configuration for this generation.
   */
  config: Config
  /**
   * Adapter that parsed the input into the universal AST.
   */
  adapter: Adapter
}

export type KubbPluginsDoneContext = {
  /**
   * Resolved configuration for this generation.
   */
  config: Config
  /**
   * Every file of the generation, with those the plugins added in `finalize`.
   */
  readonly files: ReadonlyArray<FileNode>
}

export type KubbFileProcessedContext = {
  /**
   * The file that was just printed. `text` is the printed content, before the write trims it or an output pass such as a
   * formatter rewrites it.
   */
  file: FileNode & { text: string }
}

/**
 * The moments of a generation that a host listens to with `run.on`, and what each listener gets. The generation waits for the
 * listeners, and they get the objects themselves, such as a file with its text, where an event of `run.events` is
 * plain JSON that nobody waits for. A plugin does not listen. It adds files with `finalize`.
 */
export type RunListenerPayloads = {
  'kubb:plugins:start': KubbPluginsStartContext
  'kubb:plugins:done': KubbPluginsDoneContext
  'kubb:file:processed': KubbFileProcessedContext
}

export type RunListener<TType extends keyof RunListenerPayloads> = (payload: RunListenerPayloads[TType]) => unknown

export type RunOptions = {
  /**
   * The id every event of the run carries. A random UUID when it is left out.
   */
  id?: string | undefined
}

// Only the name goes in the message: the payload can be a whole `Config`.
function toListenerError({ type, error }: { type: keyof RunListenerPayloads; error: unknown }): Error {
  return new Error(`Error in async listener for "${type}"`, { cause: toError(error) })
}

class Run {
  readonly id: string
  readonly #queue = new EventQueue<KubbEvent>({ isLossy })
  readonly #controller = new AbortController()
  readonly #listeners = new Map<string, Set<(payload: never) => unknown>>()
  #rootPattern: RegExp | undefined

  constructor({ id = randomUUID() }: RunOptions) {
    this.id = id
  }

  /**
   * Every event of the run, in order, for one reader. The run never waits for it. A reader that falls 1,024 events
   * behind gets an error, and the generation goes on.
   *
   * @example
   * ```ts
   * for await (const event of run.events) {
   *   if (event.type === eventName.stepDone) console.log(event.data.step)
   * }
   * ```
   */
  get events(): AsyncIterable<KubbEvent> {
    return this.#queue.stream
  }

  /**
   * Aborts once `cancel` is called.
   */
  get signal(): AbortSignal {
    return this.#controller.signal
  }

  /**
   * Adds `event` to the run and returns at once. Terminal control codes are stripped from its texts, and the project
   * root is cut from the paths in them. `source` is the object the event was made from, for {@link getEventSource}.
   *
   * @example
   * `run.emit({ type: eventName.message, data: { level: 'warn', message: 'Ignored the spec' } })`
   */
  emit(event: KubbEventInput, source?: EventSource): void {
    if (event.type === eventName.runStart && source && 'root' in source) this.#rootPattern = createRootPattern({ root: path.resolve(source.root) })

    const { type, data } = event
    const sent: KubbEvent = Object.assign({ run: { id: this.id }, timestamp: Date.now() }, this.#clean({ type, data } as KubbEventInput))
    if (source) sources.set(sent, source)
    this.#queue.push(sent)
  }

  /**
   * Listens to a moment of the generation, in this process. The generation waits for `listener`, and a listener that throws
   * fails the generation. Returns a function that removes it.
   *
   * @example
   * ```ts
   * const off = run.on('kubb:plugins:done', ({ files }) => console.log(`Writing ${files.length} files`))
   * ```
   */
  on<TType extends keyof RunListenerPayloads>(type: TType, listener: RunListener<TType>): () => void {
    const listeners = this.#listeners.get(type) ?? new Set()
    this.#listeners.set(type, listeners)
    listeners.add(listener)

    return () => void listeners.delete(listener)
  }

  /**
   * Calls the listeners of `type` in the order they were added, and waits for each. Core calls it.
   */
  notify<TType extends keyof RunListenerPayloads>(type: TType, payload: RunListenerPayloads[TType]): Promise<void> | void {
    const listeners = this.#listeners.get(type) as Set<RunListener<TType>> | undefined
    if (!listeners?.size) return

    return this.#notifyAll({ type, listeners: [...listeners], payload })
  }

  async #notifyAll<TType extends keyof RunListenerPayloads>({
    type,
    listeners,
    payload,
  }: {
    type: TType
    listeners: Array<RunListener<TType>>
    payload: RunListenerPayloads[TType]
  }): Promise<void> {
    for (const listener of listeners) {
      try {
        await listener(payload)
      } catch (error) {
        throw toListenerError({ type, error })
      }
    }
  }

  /**
   * Stops the generations that write into this run at their next checkpoint.
   */
  cancel(reason?: unknown): void {
    this.#controller.abort(reason)
  }

  /**
   * Ends `events` after the ones already emitted. Whoever made the run closes it.
   */
  close(): void {
    this.#queue.close()
  }

  // A field without a value is left out, so an event equals what its JSON reads back as.
  #clean<TValue extends object>(value: TValue): TValue {
    const entries = Object.entries(value).filter(([, field]) => field !== undefined)

    return Object.fromEntries(entries.map(([key, field]) => [key, this.#cleanValue({ key, value: field })])) as TValue
  }

  #cleanValue({ key, value }: { key: string; value: unknown }): unknown {
    if (Array.isArray(value)) return value.map((item) => this.#cleanValue({ key, value: item }))
    if (isRecord(value)) return this.#clean(value)
    if (typeof value !== 'string') return value
    if (!TEXT_FIELDS.has(key)) return value

    const plain = stripVTControlCharacters(value)
    const text = key === 'message' ? redactUrls(plain) : plain
    return this.#rootPattern ? text.replace(this.#rootPattern, (_match, separator?: string) => (separator ? '' : '.')) : text
  }
}

export type { Run }

/**
 * Creates the run that `createKubb(config, { run })` writes its events into. A host makes one to add its own events
 * or to set the run id. It closes the run once its work is done.
 *
 * @example
 * ```ts
 * const run = createRun({ id: 'run-1' })
 * run.emit({ type: eventName.message, data: { level: 'info', message: 'Reading the spec' } })
 * try {
 *   await createKubb(config, { run }).generate()
 * } finally {
 *   run.close()
 * }
 * ```
 */
export function createRun(options: RunOptions = {}): Run {
  return new Run(options)
}

/**
 * The object an event was made from, in the process that emitted it: the `Config` of a `kubb:run:start`, the diagnostic of
 * a `kubb:diagnostic`, the finished command of a `kubb:action:done`, and the config of a `kubb:run:done` with all its diagnostics. A terminal prints a cause, a code frame, and a failed
 * command's output from it. `undefined` for an event read from JSON, which carries only plain data.
 */
export function getEventSource<TType extends keyof EventSources>(event: KubbEvent & { type: TType }): EventSources[TType] | undefined {
  return sources.get(event) as EventSources[TType] | undefined
}

/**
 * The run that one instance reports to. `Kubb` and `MultiKubb` listen to it, read it, and stop it the same way.
 */
export class RunOwner {
  protected readonly run: Run
  readonly #isOwnRun: boolean

  constructor(run: Run | undefined) {
    this.run = run ?? createRun()
    this.#isOwnRun = !run
  }

  /**
   * What happens while `generate()` runs, in order, for one reader. Read it beside `generate()`, not after it. The
   * instance has one run, so `events` ends with the first `generate()`. With `options.run`, it ends when the host closes
   * that run.
   *
   * @example
   * ```ts
   * const kubb = createKubb(config)
   * const reading = report(kubb.events).catch(console.error)
   * await kubb.generate()
   * await reading
   * ```
   */
  get events(): Run['events'] {
    return this.run.events
  }

  /**
   * Listens to a moment of the generation, in this process. Same as `run.on`: the generation waits for `listener`, and a
   * listener that throws fails the generation. Returns a function that removes it.
   *
   * @example
   * ```ts
   * const off = kubb.on('kubb:plugins:done', ({ files }) => console.log(`Writing ${files.length} files`))
   * ```
   */
  on<TType extends keyof RunListenerPayloads>(type: TType, listener: RunListener<TType>): () => void {
    return this.run.on(type, listener)
  }

  /**
   * Stops `generate()` at its next checkpoint, which rejects it with `reason`. The instance stays canceled.
   */
  cancel(reason?: unknown): void {
    this.run.cancel(reason)
  }

  protected closeOwnRun(): void {
    if (this.#isOwnRun) this.run.close()
  }
}
