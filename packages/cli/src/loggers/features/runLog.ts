import { styleText } from 'node:util'
import {
  createGenerationProjections,
  type GenerationEventType,
  generationEventTypes,
  openRunStep,
  type RunLogEvent,
  type RunLogLine,
  type RunStep,
  type RunStepKey,
  toRunLog,
} from '@internals/shared'
import { formatMs } from '@internals/utils'
import { type KubbHooks, logLevel as logLevelMap } from '@kubb/core'
import type { LoggerContext } from './context.ts'
import type { Spinner } from './spinner.ts'

const SYMBOLS: Record<RunLogLine['level'], string> = {
  info: '',
  success: `${styleText('green', '✓')} `,
  warn: `${styleText('yellow', '⚠')} `,
  error: `${styleText('red', '✗')} `,
  output: `${styleText('dim', '│')} `,
}

/**
 * The run as the steps Kubb Studio shows too. It keeps the events of the config in flight in their wire shape and
 * hands each step's heading and lines to the feature that draws it, so the terminal and Studio word a run the same way.
 */
export class RunLog {
  readonly #ctx: LoggerContext
  #events: Array<RunLogEvent> = []
  /** Whether the run keeps its files in memory, which changes the wording of the write step. */
  inMemory = false

  constructor(ctx: LoggerContext) {
    this.#ctx = ctx
    // Only the rich view draws steps. Elsewhere a `kubb:command:line` listener would also make each command stream.
    if (ctx.silent || !ctx.human) {
      return
    }
    const projections = createGenerationProjections()
    const record = <Type extends GenerationEventType>(type: Type) => {
      ctx.onRun(type, (...args: KubbHooks[Type]) => {
        // A new config starts a new log.
        if (type === 'kubb:generation:start') this.#events = []
        this.#events.push({ type, data: projections[type](...args), timestamp: Date.now() } as RunLogEvent)
      })
    }
    for (const type of generationEventTypes) record(type)
  }

  /** Where the step stands now, or `undefined` when the run has not reached it. */
  step(key: RunStepKey): RunStep | undefined {
    return toRunLog(this.#events, { inMemory: this.inMemory }).find((step) => step.key === key)
  }

  /** Whether a step is open that prints a line about no step in particular when it ends, so the line waits for it. */
  holds(): boolean {
    return openRunStep(this.#events) !== undefined
  }

  /** `Parsed spec  Pet Store · 6 schemas · 7 operations · 44ms`, with all but the label dimmed. */
  heading({ label, detail, duration }: RunStep): string {
    const rest = [detail, duration === undefined ? undefined : formatMs(duration)].filter(Boolean).join(' · ')
    return rest ? `${label}  ${styleText('dim', rest)}` : label
  }

  /** The step's lines as the terminal prints them. Verbose lines only come with `--verbose`. */
  lines({ lines }: RunStep): Array<string> {
    const verbose = this.#ctx.logLevel >= logLevelMap.verbose
    return (
      lines
        // The printer draws warnings, errors, and coded problems itself.
        .filter((line) => !line.problem && (verbose || !line.verbose))
        .map((line) => {
          const rest = [line.detail, line.duration === undefined ? undefined : formatMs(line.duration)].filter(Boolean).join(' · ')
          const text = line.level === 'output' || line.verbose ? styleText('dim', line.text) : line.text
          const drawn = `${SYMBOLS[line.level]}${text}${rest ? `  ${styleText('dim', rest)}` : ''}`
          // A command's own output keeps no time prefix: the time would be when the step ended, not when it was written.
          return line.level === 'output' ? drawn : this.#ctx.text(drawn)
        })
    )
  }

  /** Draws a finished step: its heading where the spinner ran, then its lines as one block. */
  finish(key: RunStepKey, spinner: Spinner): void {
    const step = this.step(key)
    if (!step) {
      spinner.stop()
      return
    }
    spinner.finish(this.heading(step), step.status === 'failed' ? 'failed' : 'success')
    const lines = this.lines(step)
    if (lines.length) this.#ctx.writer.block(lines)
  }
}

export function createRunLog(ctx: LoggerContext): RunLog {
  return new RunLog(ctx)
}
