import { isCIEnvironment } from '@internals/utils'
import { getAgentProfile } from 'gunshi/agent'

/**
 * Returns `true` when the process has an interactive TTY with a valid terminal
 * width and is not running in CI.
 *
 * Some IDE-embedded terminals report `isTTY = true` but set `columns` to `0`,
 * which breaks clack's box-drawing helpers (they call `String.prototype.repeat`
 * with a negative count and throw a `RangeError`). A positive column count is
 * required before the TTY counts as usable.
 *
 * @example
 * ```ts
 * if (canUseTTY()) {
 *   renderProgressBar()
 * }
 * ```
 */
export function canUseTTY(): boolean {
  // `isTTY` is not set at all on a stream that is no terminal, whatever its type says.
  return (process.stdout.isTTY ?? false) && (process.stdout.columns ?? 0) > 0 && !isCIEnvironment()
}

/**
 * Returns `true` when output can carry spinners and clack's gutter: an interactive TTY that no AI
 * coding agent is reading. Cursor-movement escapes are hard for an agent to parse even over a
 * pseudo-TTY, so it never gets them.
 */
export function isRichOutput(): boolean {
  return !captured && canUseTTY() && !isAgent()
}

/** A line a command logged while its output is captured. */
export type CapturedLine = { level: 'info' | 'warn' | 'error' | 'step'; message: string }

let captured: Array<CapturedLine> | undefined

/**
 * Stops the log helpers from printing for the rest of the process and returns the lines they log from now on.
 * A command that prints its result as JSON calls it, since that result owns stdout.
 */
export function captureOutput(): Array<CapturedLine> {
  captured ??= []

  return captured
}

/** The lines captured since {@link captureOutput}, or `undefined` while the log helpers print. */
export function capturedOutput(): Array<CapturedLine> | undefined {
  return captured
}

/** Prints again. For tests, which share one process. */
export function releaseOutput(): void {
  captured = undefined
}

/**
 * Returns `true` when an AI coding agent, such as Claude Code, Cursor, or Codex, runs the command. Its output stays plain
 * even over a pseudo-TTY, and the telemetry notice is left out.
 */
export function isAgent(): boolean {
  return getAgentProfile().isAgent
}

/** Whether a run stops to ask something: no `--yes`, no `--dry-run`, and a person at a terminal. An AI coding agent cannot answer, even over a pseudo-TTY. */
export function isInteractiveRun({ yes, dryRun }: { yes?: unknown; dryRun?: unknown }): boolean {
  return !yes && !dryRun && (process.stdin.isTTY ?? false) && !isAgent()
}

/**
 * Names the process `Kubb` in `ps` and Activity Monitor. Only the long-running commands call it: on macOS the
 * setter costs about 10 ms, which a one-shot run would pay for a name nobody sees.
 */
export function nameProcess(): void {
  if (process.title !== 'Kubb') process.title = 'Kubb'
}
