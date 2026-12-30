import { type FinishedCommand, getEventSource, type KubbEvent } from '@kubb/core'
import type { LoggerContext } from './context.ts'

// A command's display name: its `name`, or the command line it runs.
function formatCommandLabel({ command, name, args }: { command: string; name?: string; args: ReadonlyArray<string> }): string {
  return name ?? (args.length ? `${command} ${args.join(' ')}` : command)
}

// Drops the blank lines a subprocess leaves at either end of its output, so its block does not open or close on an
// empty row.
function trimBlankLines(lines: ReadonlyArray<string>): Array<string> {
  const start = lines.findIndex((line) => line.trim())
  if (start === -1) {
    return []
  }

  return lines.slice(start, lines.findLastIndex((line) => line.trim()) + 1)
}

// Even when silent, surface a failed command's captured output. `stdout` and `stderr` only exist on a failed result.
function printFailedOutput(result: FinishedCommand): void {
  if (result.success) {
    return
  }

  if (result.stdout) console.log(result.stdout)
  if (result.stderr) console.error(result.stderr)
}

// A failed command's own output, under the command it came from, for the plain summary.
function failedOutputLines(result: FinishedCommand): Array<string> {
  if (result.success) {
    return []
  }

  const lines = trimBlankLines([result.stdout, result.stderr].filter(Boolean).join('\n').split('\n'))
  if (!lines.length) {
    return []
  }

  return [`output of \`${formatCommandLabel(result)}\`:`, ...lines.map((outputLine) => `  ${outputLine}`)]
}

/**
 * A failed command's own output, for the views that draw no steps: silent output prints it at once, and plain output
 * holds it for the summary. The rich view shows it under the command's step.
 */
class CommandOutput {
  readonly #ctx: LoggerContext
  // A failed command's output, held until the plain summary prints.
  #failedOutput: Array<string> = []

  constructor(ctx: LoggerContext) {
    this.#ctx = ctx
  }

  push(event: KubbEvent): void {
    const { human, silent } = this.#ctx
    const finished = event.type === 'kubb:action:end' && getEventSource(event)
    if (!finished || (human && !silent)) return

    if (silent) {
      printFailedOutput(finished)
      return
    }
    this.#failedOutput.push(...failedOutputLines(finished))
  }

  /**
   * Hands over the failed command output held for the plain summary.
   */
  takeFailedOutput(): Array<string> {
    return this.#failedOutput.splice(0)
  }

  reset(): void {
    this.#failedOutput = []
  }
}

export type { CommandOutput }

export function createCommandOutput(ctx: LoggerContext): CommandOutput {
  return new CommandOutput(ctx)
}
