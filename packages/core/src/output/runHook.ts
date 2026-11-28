import { type CommandResult, type RunCommandOptions, runCommand } from './runCommand.ts'

/**
 * @deprecated Use `CommandResult` instead. Removed in Kubb v6.
 */
export type HookResult = CommandResult

/**
 * @deprecated Use `RunCommandOptions` instead. Removed in Kubb v6.
 */
export type RunHookOptions = RunCommandOptions

/**
 * @deprecated Use `runCommand` instead. Removed in Kubb v6.
 */
export const runHook = runCommand
