import { inspect } from 'node:util'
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
  return process.stdout.isTTY && (process.stdout.columns ?? 0) > 0 && !isCIEnvironment()
}

let stdoutReserved = false

// A reader such as `head` can close the pipe before the run ends. The run still finishes, and its lines go nowhere.
function ignoreClosedPipe(error: NodeJS.ErrnoException): void {
  if (error.code !== 'EPIPE') throw error
}

/**
 * Keeps stdout for machine-readable lines until the result is disposed. Whatever else prints, such as a `console.log`
 * in a plugin or the config file, goes to stderr without color or spinners. `print` writes one line to stdout.
 *
 * @example
 * ```ts
 * using stdout = reserveStdout()
 * stdout.print(JSON.stringify(event))
 * ```
 */
export function reserveStdout(): Disposable & { print: (line: string) => void } {
  const { log, info, debug, dir } = console
  stdoutReserved = true
  // Stays after the dispose, because the error of the last line comes after the run ended.
  process.stdout.off('error', ignoreClosedPipe).on('error', ignoreClosedPipe)
  Object.assign(console, {
    log: console.error,
    info: console.error,
    debug: console.error,
    dir: (...[value, options]: Parameters<typeof dir>) => console.error(inspect(value, { customInspect: false, ...options })),
  })

  return {
    print: (line) => log(line),
    [Symbol.dispose]() {
      stdoutReserved = false
      Object.assign(console, { log, info, debug, dir })
    },
  }
}

/**
 * Returns `true` when output can carry spinners and clack's gutter: an interactive TTY that no AI
 * coding agent is reading. Cursor-movement escapes are hard for an agent to parse even over a
 * pseudo-TTY, so it never gets them.
 */
export function isRichOutput(): boolean {
  return !stdoutReserved && canUseTTY() && !isAgent()
}

/**
 * Returns `true` when an AI coding agent, such as Claude Code, Cursor, or Codex, runs the command. Its output stays plain
 * even over a pseudo-TTY, and the telemetry notice is left out.
 */
export function isAgent(): boolean {
  return getAgentProfile().isAgent
}

/**
 * Names the process `Kubb` in `ps` and Activity Monitor. Only the long-running commands call it: on macOS the
 * setter costs about 10 ms, which a one-shot run would pay for a name nobody sees.
 */
export function nameProcess(): void {
  if (process.title !== 'Kubb') process.title = 'Kubb'
}
