import { styleText } from 'node:util'
import { createEventSerializer, createTimeline, generationHookTypes } from '@internals/shared'
import type { EventSerializer, GenerationHookType, Step, StepLine, Timeline } from '@internals/shared'
import { formatMs } from '@internals/utils'
import { logLevel as logLevelMap } from '@kubb/core'
import type { KubbHooks } from '@kubb/core'
import type { LoggerContext } from './context.ts'
import type { Spinner } from './spinner.ts'

// Milliseconds between redraws of the node count, about clack's spinner frame rate.
const NODE_REDRAW_MS = 80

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
 * and lines once it ends, both from the shared {@link Timeline}. Only the rich view draws steps: elsewhere a
 * `kubb:command:line` listener would also make each command stream its output.
 */
class TimelineView {
  readonly #ctx: LoggerContext
  readonly #spinner: Spinner
  #timeline: Timeline = createTimeline()
  // How many steps are printed, so each prints once.
  #printedCount = 0
  // The spec's node total and the distinct nodes the plugins generated, for the plugins step's count.
  #nodeProgress = { total: 0, visited: new Set<string>(), drawnAt: 0 }

  constructor({ ctx, spinner }: TimelineViewOptions) {
    this.#ctx = ctx
    this.#spinner = spinner
    if (ctx.silent || !ctx.human) {
      return
    }

    const serializer = createEventSerializer()
    for (const type of generationHookTypes) this.#recordEvent({ type, serializer })

    ctx.onRun('kubb:build:start', ({ nodeCounts }) => {
      this.#nodeProgress.total = nodeCounts.schemas + nodeCounts.operations
    })
    ctx.onRun('kubb:generate:schema', (node) => this.#countNode(`schema:${node.name}`))
    ctx.onRun('kubb:generate:operation', (node) => this.#countNode(`operation:${node.operationId}`))
  }

  /**
   * Whether a step is open that prints a line about no step in particular when it ends, so the line waits for it.
   */
  hasOpenStep(): boolean {
    return this.#timeline.openStepKey !== null
  }

  reset(): void {
    this.#printedCount = 0
    this.#nodeProgress = { total: 0, visited: new Set(), drawnAt: 0 }
  }

  #recordEvent<TType extends GenerationHookType>({ type, serializer }: { type: TType; serializer: EventSerializer }): void {
    this.#ctx.onRun(type, (...args: KubbHooks[TType]) => {
      // A new generation starts the timeline over, and the terminal prints its steps from the first one.
      if (type === 'kubb:generation:start') this.reset()
      const event = serializer.toEvent({ type, args })
      if (event) this.#timeline.push({ ...event, timestamp: Date.now() })
      // The generation feature opens the config's group first, then starts the spinner on the parse step.
      if (type !== 'kubb:generation:start') this.#redraw()
    })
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
    const count = key === 'plugins' && this.#nodeProgress.visited.size ? this.#formatNodeCount() : detail
    const message = count ? `${label}  ${styleText('dim', count)}` : label
    if (!this.#spinner.message(this.#ctx.text(message))) this.#spinner.start(message)
  }

  #formatNodeCount(): string {
    const { visited, total } = this.#nodeProgress

    return total ? `${visited.size}/${total} nodes` : `${visited.size} nodes`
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

  #countNode(key: string): void {
    const nodes = this.#nodeProgress
    const now = Date.now()
    nodes.visited.add(key)
    if (now - nodes.drawnAt < NODE_REDRAW_MS) return

    nodes.drawnAt = now
    this.#redraw()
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
