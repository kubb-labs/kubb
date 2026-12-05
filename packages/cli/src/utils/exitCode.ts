import { Diagnostics } from '@kubb/core'

/**
 * The exit codes every command shares. `usage` follows clap, argparse, ESLint, and Prettier, and keeps
 * `1` free for `kubb generate --check` to mean "out of date". A signal exits with 128 plus its number, as the shell reports it.
 */
export const exitCode = {
  failure: 1,
  usage: 2,
  sigint: 130,
  sigterm: 143,
} as const satisfies Record<string, number>

/**
 * The exit code for an error that ended a command: `usage` for a missing or invalid argument, flag, or
 * environment variable (`KUBB_INVALID_ARGUMENT`), and `failure` for anything else.
 *
 * @example
 * ```ts
 * exitCodeOf(new Diagnostics.Error({ code: Diagnostics.code.invalidArgument, severity: 'error', message: 'Pass an id.' })) // 2
 * ```
 */
export function exitCodeOf(error: unknown): number {
  return Diagnostics.from(error).code === Diagnostics.code.invalidArgument ? exitCode.usage : exitCode.failure
}
