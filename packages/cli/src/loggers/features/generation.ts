import { styleText } from 'node:util'
import type { SummaryRenderer } from '@kubb/core'
import type { LogStatus } from '../types.ts'
import { getInputPath } from '@internals/shared'
import type { LoggerContext } from './context.ts'
import type { Phases } from './phases.ts'
import type { Printer } from './printer.ts'
import type { Progress } from './progress.ts'
import type { Spinner } from './spinner.ts'
import type { Walk } from './walk.ts'

export type GenerationOptions = { ctx: LoggerContext; spinner: Spinner; progress: Progress; walk: Walk; phases: Phases; printer: Printer }

/**
 * One config's run: the group it opens, the state every feature resets at its start, and the
 * closing line, which the lifecycle end draws too for a run that threw before its summary.
 */
class Generation {
  readonly #options: GenerationOptions
  // The running config's name, for the plain verdict of a config that ends without a summary.
  #name = ''

  constructor(options: GenerationOptions) {
    this.#options = options
    const { ctx, spinner, progress, walk, printer } = options
    const { writer, silent, text, hooks, onRun } = ctx

    hooks.hook('kubb:lifecycle:start', () => {
      this.#reset()
    })

    onRun('kubb:generation:start', async ({ config }) => {
      // A config that threw before its end has no summary, so the problems it held print before its group closes.
      await this.#flushUnfinished()
      this.#closeGroup('failed')
      this.#reset()
      this.#name = config.name ?? ''

      walk.state.totalPlugins = config.plugins?.length ?? 0
      progress.state.inMemory = config.storage?.name === 'memory'
      printer.setSpec(config)

      if (silent) {
        return
      }

      if (ctx.human) {
        const input = getInputPath(config)
        writer.group(text([styleText('bold', config.name ?? 'kubb'), input ? styleText('dim', input) : undefined].filter(Boolean).join(' ')))
      }
      ctx.groupOpen = true
      printer.state.holding = true

      spinner.start('Parsing spec')
    })

    onRun('kubb:generation:end', async ({ diagnostics = [] }) => {
      spinner.stop()
      progress.stop()
      printer.state.diagnostics = diagnostics
      // The plain summary lists the problems itself, so they wait for it. A summary that never renders, such as after
      // a reporter before `cli` threw, leaves them to the next flush.
      if (!ctx.human) {
        return
      }
      await printer.flush()
    })

    hooks.hook('kubb:lifecycle:end', async () => {
      await this.#flushUnfinished()
      this.#closeGroup('failed')
      this.#reset()
    })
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
    const { ctx, printer, phases } = this.#options
    printer.flushNotes()
    const output = phases.takeFailedOutput()
    if (output.length) ctx.writer.raw(output)
  }

  #reset(): void {
    const { spinner, progress, walk, phases, printer } = this.#options
    spinner.reset()
    progress.reset()
    walk.reset()
    phases.reset()
    printer.reset()
  }

  // A run that throws before `kubb:generation:end` never reaches the summary, so the lifecycle
  // end calls this too rather than leave a group without its closing line.
  #closeGroup(status: LogStatus): void {
    const { ctx, spinner, progress, printer } = this.#options
    if (!ctx.groupOpen) {
      return
    }
    ctx.groupOpen = false

    spinner.stop()
    progress.stop()
    if (!ctx.human) {
      return
    }
    // A check builds in memory, so its group says so instead of claiming the generation succeeded before the verdict.
    const done = progress.state.inMemory ? '✓ Built in memory' : '✓ Generation succeeded'
    ctx.writer.groupEnd(status === 'failed' ? styleText('red', printer.failedTitle()) : styleText('green', done))
  }

  // An arrow function, because the `cli` reporter calls it without the instance.
  renderSummary: SummaryRenderer = (lines, { status }) => {
    const { ctx, spinner, progress, printer } = this.#options
    if (ctx.silent || !ctx.groupOpen) {
      return
    }

    spinner.stop()
    progress.stop()
    if (ctx.human) this.#closeGroup(status)
    ctx.groupOpen = false
    ctx.writer.diagnostic([...lines])
    if (!ctx.human) {
      printer.discard()
      this.#writeNotes()
    }
  }
}

export function createGeneration(options: GenerationOptions): Generation {
  return new Generation(options)
}
