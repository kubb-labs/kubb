import * as prompts from '@clack/prompts'
import { Diagnostics } from '@kubb/core'
import { isRichOutput } from '../utils/env.ts'
import { clackWriter } from '../loggers/clackWriter.ts'
import { plainWriter, SYMBOLS } from '../loggers/plainWriter.ts'
import type { LoggerWriter } from '../loggers/types.ts'

/** The writer the loggers draw with on this terminal, so a command's own lines look like its run. */
export function writer(): LoggerWriter {
  return isRichOutput() ? clackWriter : plainWriter
}

type Level = keyof typeof SYMBOLS

// Not through the writers: in plain output a command's own info and warning carry their symbol, and clack's step keeps its spacing.
function write(level: Level, message: string): void {
  if (isRichOutput()) {
    prompts.log[level](message)

    return
  }

  console.log(`${SYMBOLS[level]} ${message}`)
}

/** Prints lines as one block, without a symbol in front of them. Not the writer's block, which drops clack's spacing around it. */
export function logBlock(lines: string | Array<string>): void {
  if (isRichOutput()) {
    prompts.log.message(lines)

    return
  }

  console.log([lines].flat().join('\n'))
}

export function logInfo(message: string): void {
  write('info', message)
}

export function logWarn(message: string): void {
  write('warn', message)
}

export function logError(message: string): void {
  write('error', message)
}

/**
 * Reports a step the command is taking, rather than something it found.
 */
export function logStep(message: string): void {
  write('step', message)
}

/**
 * Prints a failure as a diagnostic: the message, the code, and the help and cause when it has them.
 * Pass `stderr: true` when stdout belongs to something else, such as JSON output or an MCP client.
 *
 * @example
 * ```ts
 * try {
 *   await install()
 * } catch (error) {
 *   reportError(error)
 *   process.exitCode = 1
 * }
 * ```
 */
export function reportError(error: unknown, { stderr = false }: { stderr?: boolean } = {}): void {
  const message = Diagnostics.format(Diagnostics.from(error)).join('\n')
  if (stderr) {
    console.error(message)

    return
  }

  logError(message)
}
