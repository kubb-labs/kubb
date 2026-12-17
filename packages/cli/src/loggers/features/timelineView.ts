import { styleText } from 'node:util'
import {
  createGenerationProjections,
  createTimeline,
  type GenerationEventType,
  generationEventTypes,
  type Timeline,
  type TimelineEvent,
  type TimelineLine,
  StepKey,
  type TimelineStep,
} from '@internals/shared'
import { formatMs } from '@internals/utils'
import { type KubbHooks, logLevel as logLevelMap } from '@kubb/core'
import type { LoggerContext } from './context.ts'
import type { Spinner } from './spinner.ts'

/** Milliseconds between redraws of the node count, about clack's spinner frame rate. */
const NODE_REDRAW_MS = 80

const SYMBOLS: Record<TimelineLine['level'], string> = {
  info: '',
  success: `${styleText('green', '✓')} `,
  warn: `${styleText('yellow', '⚠')} `,
  error: `${styleText('red', '✗')} `,
  output: `${styleText('dim', '│')} `,
}

export type TimelineViewOptions = { ctx: LoggerContext; spinner: Spinner }

/**
 * Draws the run as the steps Kubb Studio shows too. The spinner shows the step that runs, and a step prints its heading
 * and lines once it ends, both from the shared {@link Timeline}. Only the rich view draws steps: elsewhere a
 * `kubb:command:line` listener would also make each command stream its output.
 */
export class TimelineView {
  readonly #ctx: LoggerContext
  readonly #spinner: Spinner
  #timeline: Timeline = createTimeline()
  // How many steps are printed, so each prints once.
  #printed = 0
  // The spec's node total and the distinct nodes the plugins generated, for the plugins step's count.
  #nodes = { total: 0, visited: new Set<string>(), drawnAt: 0 }

  constructor({ ctx, spinner }: TimelineViewOptions) {
    this.#ctx = ctx
    this.#spinner = spinner
    if (ctx.silent || !ctx.human) {
      return
    }

    const projections = createGenerationProjections()
    const record = <Type extends GenerationEventType>(type: Type) => {
      ctx.onRun(type, (...args: KubbHooks[Type]) => {
        if (type === 'kubb:generation:start') {
          const [{ config }] = args as KubbHooks['kubb:generation:start']
          this.#timeline = createTimeline({ inMemory: config.storage?.name === 'memory' })
          this.reset()
        }
        this.#timeline.push({ type, data: projections[type](...args), timestamp: Date.now() } as TimelineEvent)
        // The generation feature opens the config's group first, then starts the spinner on the parse step.
        if (type !== 'kubb:generation:start') this.#draw()
      })
    }
    for (const type of generationEventTypes) record(type)

    ctx.onRun('kubb:build:start', ({ nodeCounts }) => {
      this.#nodes.total = nodeCounts.schemas + nodeCounts.operations
    })
    ctx.onRun('kubb:generate:schema', (node) => this.#visit(`schema:${node.name}`))
    ctx.onRun('kubb:generate:operation', (node) => this.#visit(`operation:${node.operationId}`))
  }

  /** Whether a step is open that prints a line about no step in particular when it ends, so the line waits for it. */
  holds(): boolean {
    return this.#timeline.openStep !== undefined
  }

  reset(): void {
    this.#printed = 0
    this.#nodes = { total: 0, visited: new Set(), drawnAt: 0 }
  }

  // Prints each step that ended since the last draw, then shows the one that runs on the spinner.
  #draw(): void {
    const steps = this.#timeline.steps.filter((step) => step.key !== StepKey.RESULT)
    for (const step of steps.slice(this.#printed)) {
      if (step.status === 'running') {
        this.#show(step)
        return
      }
      this.#print(step)
      this.#printed++
    }
  }

  #show({ key, label, detail }: TimelineStep): void {
    const { visited, total } = this.#nodes
    // Plugins all end after one shared node walk, so the node count is what moves while they run.
    const count = key === StepKey.PLUGINS && visited.size ? `${visited.size}${total ? `/${total}` : ''} nodes` : detail
    const message = count ? `${label}  ${styleText('dim', count)}` : label
    if (!this.#spinner.message(this.#ctx.text(message))) this.#spinner.start(message)
  }

  #print(step: TimelineStep): void {
    this.#spinner.finish(heading(step), step.status === 'failed' ? 'failed' : 'success')
    const lines = this.#lines(step)
    if (lines.length) this.#ctx.writer.block(lines)
  }

  // The step's lines as the terminal prints them. Verbose lines only come with `--verbose`, and the printer draws
  // warnings, errors, and coded problems itself.
  #lines({ lines }: TimelineStep): Array<string> {
    const verbose = this.#ctx.logLevel >= logLevelMap.verbose
    return lines
      .filter((line) => !line.problem && (verbose || !line.verbose))
      .map((line) => {
        const rest = [line.detail, line.duration === undefined ? undefined : formatMs(line.duration)].filter(Boolean).join(' · ')
        const text = line.level === 'output' || line.verbose ? styleText('dim', line.text) : line.text
        const drawn = `${SYMBOLS[line.level]}${text}${rest ? `  ${styleText('dim', rest)}` : ''}`
        // A command's own output keeps no time prefix: the time would be when the step ended, not when it was written.
        return line.level === 'output' ? drawn : this.#ctx.text(drawn)
      })
  }

  #visit(key: string): void {
    const nodes = this.#nodes
    nodes.visited.add(key)
    const now = Date.now()
    if (now - nodes.drawnAt < NODE_REDRAW_MS) return
    nodes.drawnAt = now
    this.#draw()
  }
}

/** `Parsed spec  Pet Store · 6 schemas · 7 operations · 44ms`, with all but the label dimmed. */
function heading({ label, detail, duration }: TimelineStep): string {
  const rest = [detail, duration === undefined ? undefined : formatMs(duration)].filter(Boolean).join(' · ')
  return rest ? `${label}  ${styleText('dim', rest)}` : label
}

export function createTimelineView(options: TimelineViewOptions): TimelineView {
  return new TimelineView(options)
}
