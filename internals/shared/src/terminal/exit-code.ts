import { Diagnostics } from '@kubb/core'

/**
 * The exit codes every command shares. A signal exits with 128 plus its number, as the shell reports it.
 */
export const exitCode = {
  failure: 1,
  usage: 2,
  /** The extensions are installed and only their runtime libraries are not. Studio counts it as installed. */
  librariesMissing: 3,
  sigint: 130,
  sigterm: 143,
} as const
exitCode satisfies Record<string, number>

/**
 * The exit code for an error that ended a command: `usage` for a missing or invalid argument, flag, or
 * environment variable (`KUBB_INVALID_ARGUMENT`), and `failure` for anything else.
 */
export function exitCodeOf(error: unknown): number {
  return Diagnostics.from(error).code === Diagnostics.code.invalidArgument ? exitCode.usage : exitCode.failure
}
