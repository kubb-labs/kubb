import { styleText } from 'node:util'
import { type Config, getEventSource, type KubbEvent } from '@kubb/core'
import { getInputPath } from '@internals/utils'
import type { SummaryRenderer } from '@internals/shared'
import type { CommandOutput } from './commandOutput.ts'
import type { LoggerContext } from './context.ts'
import type { Printer } from './printer.ts'
import type { TimelineView } from './timelineView.ts'
import type { Spinner } from './spinner.ts'

export type GenerationOptions = { ctx: LoggerContext; spinner: Spinner; timelineView: TimelineView; commandOutput: CommandOutput; printer: Printer }

/**
 * One config's run: the group it opens, the state every feature resets at its start, and the
 * closing line, which `close` draws too for a run that threw before its summary.
 */
class Generation {
  readonly #options: GenerationOptions
  // The running config's name, for the plain verdict of a config that ends without a summary.
  #name = ''
  // Whether the running config keeps its files in memory, as a check does.
  #inMemory = false

  constructor(options: GenerationOptions) {
    this.#options = options
  }

  async push(event: KubbEvent): Promise<void> {
    if (event.type === 'kubb:start') await this.#start(getEventSource(event))
    if (event.type === 'kubb:result') await this.#end()
  }

  async #start(config: Config | undefined): Promise<void> {
    const { ctx, spinner, printer } = this.#options
    const { writer, silent, text } = ctx
    await this.close()
    if (!config) return
    this.#name = config.name ?? ''
    this.#inMemory = config.output.write === false
    printer.setSpec(config)
    if (silent) return

    if (ctx.human) {
      const input = getInputPath(config)
      writer.group(text([styleText('bold', config.name ?? 'kubb'), input ? styleText('dim', input) : undefined].filter(Boolean).join(' ')))
    }
    ctx.groupOpen = true
    printer.state.holding = true

    spinner.start('Parsing spec')
  }

  async #end(): Promise<void> {
    const { ctx, spinner, printer } = this.#options
    spinner.stop()
    // The plain summary lists the problems itself, so they wait for it. A summary that never renders leaves them to
    // the next flush.
    if (ctx.human) await printer.flush()
  }

  /**
   * Ends what is still open. A config that threw before its end has no summary, so the problems it held print before
   * its group closes.
   */
  async close(): Promise<void> {
    await this.#flushUnfinished()
    this.#closeGroup(styleText('red', '✗ Generation failed'))
    this.#reset()
  }

  // Prints what a config held when it ended without a summary. Plain output leads with the verdict, so its problems go
  // under a failed headline.
  async #flushUnfinished(): Promise<void> {
    const { ctx, printer } = this.#options
    if (ctx.human) {
      return printer.flush()
    }

    await printer.flush(['✗ kubb generate failed', ...(this.#name ? [`config: ${this.#name}`] : [])])
    this.#writeNotes()
  }

  // What the plain summary leaves out, after its verdict: the warnings, then a failed command's own output.
  #writeNotes(): void {
    const { ctx, printer, commandOutput } = this.#options
    printer.flushNotes()
    const output = commandOutput.takeFailedOutput()
    if (output.length) ctx.writer.raw(output)
  }

  #reset(): void {
    const { spinner, timelineView, commandOutput, printer } = this.#options
    spinner.reset()
    timelineView.reset()
    commandOutput.reset()
    printer.reset()
  }

  // A run that throws before its `kubb:result` never reaches the summary, so `close` calls this too rather than
  // leave a group without its closing line.
  #closeGroup(title: string): void {
    const { ctx, spinner } = this.#options
    if (!ctx.groupOpen) {
      return
    }
    ctx.groupOpen = false

    spinner.stop()
    if (ctx.human) ctx.writer.groupEnd(title)
  }

  // An arrow function, because `printSummary` calls it without the instance.
  renderSummary: SummaryRenderer = (lines, { status }) => {
    const { ctx, printer } = this.#options
    if (ctx.silent || !ctx.groupOpen) {
      return
    }

    // A check builds in memory, so its group says so instead of claiming the generation succeeded before the verdict.
    const done = this.#inMemory ? '✓ Built in memory' : '✓ Generation succeeded'
    this.#closeGroup(status === 'failed' ? styleText('red', printer.failedTitle()) : styleText('green', done))
    ctx.writer.diagnostic([...lines])
    if (!ctx.human) {
      printer.release()
      this.#writeNotes()
    }
  }
}

export type { Generation }

export function createGeneration(options: GenerationOptions): Generation {
  return new Generation(options)
}
