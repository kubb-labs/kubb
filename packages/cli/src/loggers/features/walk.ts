import process from 'node:process'
import { styleText } from 'node:util'
import { formatMs, getElapsedMs } from '@internals/utils'
import { formatBar } from '../banner.ts'
import { pluralize } from '../../ui/text.ts'
import type { LoggerContext } from './context.ts'
import type { RunLog } from './runLog.ts'
import type { Spinner } from './spinner.ts'

/** Milliseconds between redraws of the live generation block, about clack's spinner frame rate. */
const WALK_REDRAW_MS = 80

export type WalkState = {
  /** `process.hrtime()` snapshot taken at the start of generation, for the elapsed time. */
  hrStart: [number, number]
  /** The node walk's live state: the spec's node total, the distinct nodes generated, and each plugin's count and current node. */
  walk: { total: number; visited: Set<string>; plugins: Map<string, { count: number; current: string }> }
  lastWalkDraw: number
}

function createState(): WalkState {
  return {
    hrStart: process.hrtime(),
    walk: { total: 0, visited: new Set(), plugins: new Map() },
    lastWalkDraw: 0,
  }
}

export type WalkOptions = { ctx: LoggerContext; spinner: Spinner; runLog: RunLog }

/**
 * The parse and plugin steps: the live generation block while the plugins share one node walk, then each step's
 * heading and lines from the run log.
 */
export class Walk {
  readonly state: WalkState = createState()
  readonly #ctx: LoggerContext
  readonly #spinner: Spinner

  constructor({ ctx, spinner, runLog }: WalkOptions) {
    this.#ctx = ctx
    this.#spinner = spinner
    const { silent, human, onRun } = ctx
    const { state } = this
    if (silent || !human) {
      return
    }

    onRun('kubb:build:start', ({ nodeCounts: { schemas, operations } }) => {
      state.walk.total = schemas + operations
      runLog.finish('parse', spinner)
      spinner.start('Running plugins')
    })

    // Plugins all end after one shared node walk, so per-node hooks keep the step live.
    onRun('kubb:generate:schema', (node, { plugin }) => this.#onNode({ key: `schema:${node.name}`, name: node.name ?? 'schema', plugin: plugin.name }))
    onRun('kubb:generate:operation', (node, { plugin }) => this.#onNode({ key: `operation:${node.operationId}`, name: node.operationId, plugin: plugin.name }))

    // The plugin results print once the walk ends: a step redraws over anything written while it runs.
    onRun('kubb:plugins:end', () => runLog.finish('plugins', spinner))
  }

  #onNode({ key, name, plugin }: { key: string; name: string; plugin: string }): void {
    const { state } = this
    const { total, visited, plugins } = state.walk
    visited.add(key)
    plugins.set(plugin, { count: (plugins.get(plugin)?.count ?? 0) + 1, current: name })

    // Counting stays per node; the redraw waits for the spinner's next frame.
    const now = Date.now()
    if (now - state.lastWalkDraw < WALK_REDRAW_MS) return
    state.lastWalkDraw = now

    const elapsed = styleText('dim', formatMs(getElapsedMs(state.hrStart)))
    const head = total
      ? `Running plugins  ${formatBar(visited.size, total)}  ${visited.size}/${total} nodes  ${elapsed}`
      : `Running plugins  ${pluralize(visited.size, 'node')}  ${elapsed}`
    const width = Math.max(...[...plugins.keys()].map((pluginName) => pluginName.length))
    const rows = [...plugins].map(
      ([pluginName, row]) =>
        `${styleText('dim', '│')}   ${pluginName.padEnd(width)}  ${styleText('dim', String(row.count).padStart(4))}  ${styleText('cyan', row.current)}`,
    )
    this.#spinner.message(this.#ctx.text([head, ...rows].join('\n')))
  }

  reset(): void {
    Object.assign(this.state, createState())
  }
}

export function createWalk(options: WalkOptions): Walk {
  return new Walk(options)
}
