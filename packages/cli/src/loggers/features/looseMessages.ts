import process from 'node:process'
import { styleText } from 'node:util'
import { getElapsedMs } from '@internals/utils'
import { logLevel as logLevelMap } from '@kubb/core'
import type { KubbHooks } from '@kubb/core'
import { formatMsWithColor } from '../banner.ts'
import type { LoggerContext } from './context.ts'
import type { TimelineView } from './timelineView.ts'
import type { Spinner } from './spinner.ts'

// A command's display name: its `name`, or the command line it runs.
function formatCommandLabel({ command, name, args }: { command: string; name?: string; args?: ReadonlyArray<string> }): string {
  return name ?? (args?.length ? `${command} ${args.join(' ')}` : command)
}

// Drops the blank lines a subprocess leaves at either end of its output, so its block does not open or close on an
// empty row.
function trimBlankEdges(lines: ReadonlyArray<string>): Array<string> {
  const start = lines.findIndex((line) => line.trim())
  if (start === -1) {
    return []
  }

  return lines.slice(start, lines.findLastIndex((line) => line.trim()) + 1)
}

// Even when silent, surface a failed command's captured output. `stdout` and `stderr` only exist on a failed result.
function printFailedOutput(result: KubbHooks['kubb:command:end'][0]): void {
  if (result.success) {
    return
  }

  if (result.stdout) console.log(result.stdout)
  if (result.stderr) console.error(result.stderr)
}

// A failed command's own output, under the command it came from, for the plain summary.
function failedOutputLines(result: KubbHooks['kubb:command:end'][0]): Array<string> {
  if (result.success) {
    return []
  }

  const lines = trimBlankEdges([result.stdout, result.stderr].filter(Boolean).join('\n').split('\n'))
  if (!lines.length) {
    return []
  }

  return [`output of \`${formatCommandLabel(result)}\`:`, ...lines.map((outputLine) => `  ${outputLine}`)]
}

export type LooseMessagesOptions = { ctx: LoggerContext; spinner: Spinner; timelineView: TimelineView }

/**
 * The lines that belong to no step: info and success messages, and commands that run outside the format, lint, and
 * post-generate steps. A line that comes while a step is open waits for that step, which prints it when it ends.
 * Plain and silent output only get a failed command's own output.
 */
class LooseMessages {
  readonly #ctx: LoggerContext
  readonly #spinner: Spinner
  // The commands that run outside a step, which report on their own.
  #runningCommands = new Map<string, { startedAt: [number, number] }>()
  // A failed command's output, held until the plain summary prints.
  #failedOutput: Array<string> = []

  constructor({ ctx, spinner, timelineView }: LooseMessagesOptions) {
    this.#ctx = ctx
    this.#spinner = spinner
    const { writer, silent, logLevel, text, line, onRun } = ctx

    onRun('kubb:command:end', (result) => this.#endCommand(result))

    // Only the human view gets these: the missing `kubb:command:line` listener is also what tells the runner not to
    // stream, so only a failed command's output reaches plain output.
    if (silent || !ctx.human) {
      return
    }

    onRun('kubb:info', ({ message, info }) => {
      if (timelineView.hasOpenStep()) {
        return
      }
      writer.info(line(styleText('blue', 'ℹ'), message, info))
    })

    onRun('kubb:success', ({ message, info }) => {
      if (timelineView.hasOpenStep()) {
        return
      }
      writer.success(line(styleText('green', '✓'), message, logLevel >= logLevelMap.info ? info : undefined))
    })

    onRun('kubb:command:start', ({ id, command, name, args }) => {
      if (!id || timelineView.hasOpenStep()) {
        return
      }
      this.#runningCommands.set(id, { startedAt: process.hrtime() })
      spinner.message(text(`Running ${styleText('dim', formatCommandLabel({ command, name, args }))}`))
    })

    onRun('kubb:command:line', ({ id, line: commandLine }) => {
      if (this.#runningCommands.has(id)) writer.raw([commandLine])
    })
  }

  #endCommand(result: KubbHooks['kubb:command:end'][0]): void {
    const { id, command, name, args, success, error } = result
    if (!id) {
      return
    }

    if (this.#ctx.silent) {
      printFailedOutput(result)
      return
    }
    if (!this.#ctx.human) {
      this.#failedOutput.push(...failedOutputLines(result))
      return
    }

    const active = this.#runningCommands.get(id)
    if (!active) {
      return
    }
    this.#runningCommands.delete(id)

    const label = styleText('dim', formatCommandLabel({ command, name, args }))
    const reason = error?.message ? ` (${error.message})` : ''
    const outcome = success
      ? `${styleText('green', '✓')} ${label} in ${formatMsWithColor(getElapsedMs(active.startedAt))}`
      : `${styleText('red', '✗')} ${label} failed${reason}`

    this.#spinner.stop()
    this.#ctx.writer.step(this.#ctx.text(outcome))
  }

  /**
   * Hands over the failed command output held for the plain summary.
   */
  takeFailedOutput(): Array<string> {
    return this.#failedOutput.splice(0)
  }

  reset(): void {
    this.#runningCommands = new Map()
    this.#failedOutput = []
  }
}

export type { LooseMessages }

export function createLooseMessages(options: LooseMessagesOptions): LooseMessages {
  return new LooseMessages(options)
}
