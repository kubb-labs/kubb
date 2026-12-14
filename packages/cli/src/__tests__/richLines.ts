import { createPlainWriter } from '../loggers/plainWriter.ts'
import type { LoggerWriter } from '../loggers/types.ts'

/**
 * Draws the rich view as lines through `write`, so a test can read what a person at a terminal sees. clack puts no
 * blank line between blocks, so the one the plain writer adds is dropped.
 */
export function createRichLines(write: (line: string) => void): LoggerWriter {
  return { ...createPlainWriter((line) => write(line.replace(/^\n/, ''))), mode: 'rich' }
}
