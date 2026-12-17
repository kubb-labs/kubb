import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { stripVTControlCharacters } from 'node:util'
import type { GenerationCommand, GenerationEvent, GenerationEventPayloads, SerializedEvent } from '@internals/shared'
import { getElapsedMs } from '@internals/utils'
import { version } from '../../package.json'

export type CommandRunOptions = {
  command: GenerationCommand
  /**
   * Called with each event as the run sends it.
   */
  onEvent?: (event: GenerationEvent) => void
}

/**
 * One run of a command as the events Kubb Studio reads from a generation: a `kubb:start`, the steps and messages the
 * command prints, and a `kubb:result`.
 */
class CommandRun {
  readonly events: Array<GenerationEvent> = []
  readonly #id = randomUUID()
  readonly #onEvent: CommandRunOptions['onEvent']

  constructor({ command, onEvent }: CommandRunOptions) {
    this.#onEvent = onEvent
    this.emit({ type: 'kubb:start', data: { command, kubbVersion: version, capabilities: [] } })
  }

  emit(event: SerializedEvent): void {
    const sent: GenerationEvent = { version: 2, run: { id: this.#id }, ...event, timestamp: Date.now() }
    this.events.push(sent)
    this.#onEvent?.(sent)
  }
}

export type { CommandRun }

const activeRun = new AsyncLocalStorage<CommandRun>()

function createCommandRun(options: CommandRunOptions): CommandRun {
  return new CommandRun(options)
}

/**
 * Runs `task` as one run of a command. What the task prints through the `ui` helpers also goes out as the run's
 * events.
 *
 * @example
 * ```ts
 * await withCommandRun({ command: 'add' }, () => addExtensions(options))
 * ```
 */
export function withCommandRun<TResult>(options: CommandRunOptions, task: (run: CommandRun) => Promise<TResult>): Promise<TResult> {
  const run = createCommandRun(options)

  return activeRun.run(run, () => task(run))
}

/**
 * Sends `event` on the run in flight. Outside a run it does nothing.
 */
export function emitRunEvent(event: SerializedEvent): void {
  activeRun.getStore()?.emit(event)
}

/**
 * Ends the run in flight with its outcome and the time since `hrStart`.
 */
export function emitRunResult({ hrStart, ...result }: Omit<GenerationEventPayloads['kubb:result'], 'duration'> & { hrStart: [number, number] }): void {
  emitRunEvent({ type: 'kubb:result', data: { ...result, duration: Math.round(getElapsedMs(hrStart)) } })
}

/**
 * A printed line as an event carries it: without terminal styling or the indent of its block.
 */
export function toEventText(line: string): string {
  return stripVTControlCharacters(line).trim()
}
