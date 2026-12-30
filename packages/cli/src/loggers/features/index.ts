import type { RunnerEvent } from '@kubb/studio'
import type { SummaryRenderer } from '@internals/shared'
import { type CommandOutput, createCommandOutput } from './commandOutput.ts'
import { createLoggerContext, type LoggerContext, type LoggerContextOptions } from './context.ts'
import { createGeneration, type Generation } from './generation.ts'
import { createPrinter, type Printer } from './printer.ts'
import { createSession, type Session } from './session.ts'
import { createSpinner } from './spinner.ts'
import { createTimelineView, type TimelineView } from './timelineView.ts'

/**
 * Draws a run's events with a {@link LoggerWriter}. Each feature handles one concern. The rich writer gets one group
 * per config and one step per step of the run, worded by the timeline that Kubb Studio shows too. Both get the
 * summary, the plain one only that.
 */
class Logger {
  readonly #ctx: LoggerContext
  readonly #timelineView: TimelineView
  readonly #commandOutput: CommandOutput
  readonly #printer: Printer
  readonly #session: Session
  readonly #generation: Generation

  constructor(options: LoggerContextOptions) {
    const ctx = createLoggerContext(options)
    const spinner = createSpinner(ctx)
    this.#ctx = ctx
    this.#timelineView = createTimelineView({ ctx, spinner })
    this.#commandOutput = createCommandOutput(ctx)
    this.#printer = createPrinter({ ctx, spinner })
    this.#session = createSession({ ctx, spinner })
    this.#generation = createGeneration({ ctx, spinner, timelineView: this.#timelineView, commandOutput: this.#commandOutput, printer: this.#printer })
  }

  /**
   * Writes the summary inside the group opened for its config, and closes the group.
   */
  get renderSummary(): SummaryRenderer {
    return this.#generation.renderSummary
  }

  /**
   * Draws one event. `summarize` prints the summary of the config that a `kubb:result` ends.
   */
  async push({ event, summarize }: { event: RunnerEvent; summarize: () => Promise<void> }): Promise<void> {
    if (!('run' in event)) {
      this.#session.push(event)
      return
    }
    // A run of a Studio session is one line, which the session draws.
    const drawsRun = !this.#ctx.session
    const ends = event.type === 'kubb:result'
    if (drawsRun && !ends) this.#timelineView.push(event)
    if (drawsRun) this.#commandOutput.push(event)
    await this.#printer.push(event)
    this.#session.pushRun(event)
    if (drawsRun) await this.#generation.push(event)
    if (ends) await summarize()
    // A step that never ended closes with the result, under the summary.
    if (drawsRun && ends) this.#timelineView.push(event)
  }

  /**
   * Ends what a run that threw left open.
   */
  close(): Promise<void> {
    return this.#generation.close()
  }
}

export type { Logger }

export function createLogger(options: LoggerContextOptions): Logger {
  return new Logger(options)
}
