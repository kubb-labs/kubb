import { Diagnostics } from '../../diagnostics/diagnostics.ts'
import { exitCode } from './exit-code.ts'

/**
 * The exit code for an error that ended a command: `usage` for a missing or invalid argument, flag, or
 * environment variable (`KUBB_INVALID_ARGUMENT`), and `failure` for anything else.
 */
export function exitCodeOf(error: unknown): number {
  return Diagnostics.from(error).code === Diagnostics.code.invalidArgument ? exitCode.usage : exitCode.failure
}
