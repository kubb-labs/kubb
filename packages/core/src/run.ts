import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { createEventQueue, createRootPattern, isRecord, redactUrls } from '@internals/utils'
import type { Diagnostic } from './diagnostics.ts'
import { eventName, isLossy, type KubbEvent, type KubbEventInput } from './kubbEvents.ts'
import type { FinishedCommand } from './output/runCommand.ts'
import type { Config } from './types.ts'

export type EventSources = {
  'kubb:start': Config
  'kubb:diagnostic': Diagnostic
  'kubb:message': Error
  'kubb:action:end': FinishedCommand
  'kubb:result': { config: Config; diagnostics: Array<Diagnostic> }
}

export type EventSource = EventSources[keyof EventSources]

const sourcesKey = Symbol.for('kubb.events.sources')

type SourcesHost = typeof globalThis & { [sourcesKey]?: WeakMap<KubbEvent, EventSource> }

// On `globalThis`, so a host reads the source of an event that another copy of `@kubb/core` emitted.
const sources = ((globalThis as SourcesHost)[sourcesKey] ??= new WeakMap())

// The fields that hold text a plugin, a tool, or a person wrote.
const TEXT_FIELDS = new Set(['message', 'info', 'details', 'label', 'line', 'title', 'help', 'input', 'command', 'args'])

export type RunOptions = {
  /**
   * The id every event of the run carries. A random UUID when it is left out.
   */
  id?: string
  /**
   * Keeps error stacks in the events. They hold local paths and source lines, so they stay out by default.
   */
  debug?: boolean
}

class Run {
  readonly id: string
  readonly #debug: boolean
  readonly #queue = createEventQueue<KubbEvent>({ isLossy })
  readonly #controller = new AbortController()
  #seq = 0
  #rootPattern: RegExp | undefined

  constructor({ id = randomUUID(), debug = false }: RunOptions) {
    this.id = id
    this.#debug = debug
  }

  /**
   * Every event of the run, in order, for one reader. The run never waits for it. A reader that falls 1,024 events
   * behind gets an error, and the build goes on.
   *
   * @example
   * ```ts
   * for await (const event of run.events) {
   *   if (event.type === 'kubb:step:end') console.log(event.data.step)
   * }
   * ```
   */
  get events(): AsyncIterable<KubbEvent> {
    return this.#queue.stream
  }

  /**
   * Whether the run takes no more events.
   */
  get closed(): boolean {
    return this.#queue.closed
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
   * `run.emit({ type: 'kubb:message', data: { level: 'warn', message: 'Ignored the spec' } })`
   */
  emit(event: KubbEventInput, source?: EventSource): void {
    if (this.closed) return
    if (event.type === eventName.start && source && 'root' in source) this.#rootPattern = createRootPattern({ root: path.resolve(source.root) })

    const { type, data } = event
    const sent: KubbEvent = Object.assign({ seq: this.#seq++, run: { id: this.id }, timestamp: Date.now() }, this.#clean({ type, data } as KubbEventInput))
    if (source) sources.set(sent, source)
    this.#queue.push(sent)
  }

  /**
   * Stops the builds that write into this run at their next checkpoint.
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
    const entries = Object.entries(value).filter(([key, field]) => field !== undefined && (key !== 'stack' || this.#debug))

    return Object.fromEntries(entries.map(([key, field]) => [key, this.#cleanValue({ key, value: field })])) as TValue
  }

  #cleanValue({ key, value }: { key: string; value: unknown }): unknown {
    if (Array.isArray(value)) return value.map((item) => this.#cleanValue({ key, value: item }))
    if (isRecord(value)) return this.#clean(value)
    if (typeof value !== 'string') return value
    if (key === 'stack') return redactUrls(stripVTControlCharacters(value))
    if (!TEXT_FIELDS.has(key)) return value

    const plain = stripVTControlCharacters(value)
    const text = key === 'message' ? redactUrls(plain) : plain
    return this.#rootPattern ? text.replace(this.#rootPattern, (_match, separator?: string) => (separator ? '' : '.')) : text
  }
}

export type { Run }

/**
 * Creates the run that `Kubb.generate(configs, { run })` writes its events into. A host makes one to add its own events
 * or to set the run id. It closes the run once its work is done.
 *
 * @example
 * ```ts
 * const run = createRun({ id: 'run-1' })
 * run.emit({ type: 'kubb:message', data: { level: 'info', message: 'Reading the spec' } })
 * for await (const { success } of Kubb.generate(configs, { run })) console.log(success)
 * run.close()
 * ```
 */
export function createRun(options: RunOptions = {}): Run {
  return new Run(options)
}

/**
 * A run whose events nobody can read, so none are queued.
 */
export function createClosedRun(): Run {
  const run = createRun()
  run.close()

  return run
}

/**
 * The object an event was made from, in the process that emitted it: the `Config` of a `kubb:start`, the diagnostic of
 * a `kubb:diagnostic`, the `Error` of a `kubb:message` with level `error`, the finished command of a `kubb:action:end`,
 * and the config of a `kubb:result` with all its diagnostics. A terminal prints a cause, a code frame, and a failed
 * command's output from it. `undefined` for an event read from JSON, which carries only plain data.
 */
export function getEventSource<TType extends keyof EventSources>(event: KubbEvent & { type: TType }): EventSources[TType] | undefined {
  return sources.get(event) as EventSources[TType] | undefined
}
