import { styleText } from 'node:util'
import { createTimeline } from '@internals/shared'
import type { Step, StepLine, Timeline } from '@internals/shared'
import { formatMs } from '@internals/utils'
import { logLevel as logLevelMap } from '@kubb/core'
import type { KubbEvent } from '@kubb/core'
import type { LoggerContext } from './context.ts'
import type { Spinner } from './spinner.ts'

const LEVEL_SYMBOLS = {
  info: '',
  success: `${styleText('green', '✓')} `,
  warn: `${styleText('yellow', '⚠')} `,
  error: `${styleText('red', '✗')} `,
  output: `${styleText('dim', '│')} `,
} as const satisfies Record<StepLine['level'], string>

export type TimelineViewOptions = { ctx: LoggerContext; spinner: Spinner }

/**
 * Draws the run as the steps Kubb Studio shows too. The spinner shows the step that runs, and a step prints its heading
 * and lines once it ends, both from the shared {@link Timeline}. Only the rich view draws steps.
 */
class TimelineView {
  readonly #ctx: LoggerContext
  readonly #spinner: Spinner
  readonly #timeline: Timeline = createTimeline()
  // How many steps are printed, so each prints once.
  #printedCount = 0
  // How many of the spec's nodes the plugins visited, for the plugins step's count.
  #nodes: { completed: number; total: number } | undefined

  constructor({ ctx, spinner }: TimelineViewOptions) {
    this.#ctx = ctx
    this.#spinner = spinner
  }

  push(event: KubbEvent): void {
    if (this.#ctx.silent || !this.#ctx.human) return
    // The timeline starts over with a new generation, and the terminal prints its steps from the first one.
    if (event.type === 'kubb:start') this.reset()
    if (event.type === 'kubb:step:progress' && event.data.nodes) this.#nodes = event.data.nodes
    this.#timeline.push(event)
    // The generation feature opens the config's group first, then starts the spinner on the parse step.
    if (event.type !== 'kubb:start') this.#redraw()
  }

  reset(): void {
    this.#printedCount = 0
    this.#nodes = undefined
  }

  // Prints each step that ended since the last draw, then shows the one that runs on the spinner.
  #redraw(): void {
    const steps = this.#timeline.steps.filter((step) => step.key !== 'result')
    for (const step of steps.slice(this.#printedCount)) {
      if (step.status === 'running') {
        this.#showRunning(step)
        return
      }

      this.#printStep(step)
      this.#printedCount++
    }
  }

  #showRunning({ key, label, detail }: Step): void {
    // Plugins all end after one shared node walk, so the node count is what moves while they run.
    const nodes = key === 'plugins' && this.#nodes
    const count = nodes ? `${nodes.completed}/${nodes.total} nodes` : detail
    const message = count ? `${label}  ${styleText('dim', count)}` : label
    if (!this.#spinner.message(this.#ctx.text(message))) this.#spinner.start(message)
  }

  #printStep(step: Step): void {
    this.#spinner.finish(formatHeading(step), step.status === 'failed' ? 'failed' : 'success')
    const lines = this.#formatLines(step)
    if (lines.length) this.#ctx.writer.block(lines)
  }

  // The step's lines as the terminal prints them. Verbose lines only come with `--verbose`, and the printer draws
  // warnings, errors, and coded problems itself.
  #formatLines({ lines }: Step): Array<string> {
    const verbose = this.#ctx.logLevel >= logLevelMap.verbose

    return lines
      .filter((line) => !line.isProblem && (verbose || !line.verbose))
      .map((line) => {
        const suffix = [line.detail, line.duration === undefined ? undefined : formatMs(line.duration)].filter(Boolean).join(' · ')
        const text = line.level === 'output' || line.verbose ? styleText('dim', line.text) : line.text
        const row = `${LEVEL_SYMBOLS[line.level]}${text}${suffix ? `  ${styleText('dim', suffix)}` : ''}`
        // A command's own output keeps no time prefix: the time would be when the step ended, not when it was written.
        return line.level === 'output' ? row : this.#ctx.text(row)
      })
  }
}

export type { TimelineView }

// `Parsed spec  Pet Store · 6 schemas · 7 operations · 44ms`, with all but the label dimmed.
function formatHeading({ label, detail, duration }: Step): string {
  const suffix = [detail, duration === undefined ? undefined : formatMs(duration)].filter(Boolean).join(' · ')

  return suffix ? `${label}  ${styleText('dim', suffix)}` : label
}

export function createTimelineView(options: TimelineViewOptions): TimelineView {
  return new TimelineView(options)
}
