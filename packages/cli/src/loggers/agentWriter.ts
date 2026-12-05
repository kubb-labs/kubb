import { stripVTControlCharacters } from 'node:util'
import { SYMBOLS } from './plainWriter.ts'
import type { LoggerWriter } from './types.ts'

const skip = () => {}

/**
 * Draws for an AI coding agent: each summary, then its warnings and failed command output, as plain blocks with a blank
 * line between them. Steps, progress, plugin timings, and the update notice cost tokens without telling it anything.
 */
export function createAgentWriter(write: (line: string) => void): LoggerWriter {
  let blocks = 0
  const writeBlock = (lines: Array<string>) => write(stripVTControlCharacters([...(blocks++ ? [''] : []), ...lines].join('\n')))

  return {
    mode: 'agent',
    group: skip,
    groupEnd: skip,
    step: skip,
    info: skip,
    success: skip,
    warn: (text) => writeBlock([text]),
    error: (text) => writeBlock([`${SYMBOLS.error} ${text}`]),
    block: skip,
    raw: writeBlock,
    diagnostic: writeBlock,
    update: skip,
    spinner: () => ({ start: skip, message: skip, clear: skip, stop: skip, error: skip }),
    progress: () => ({ start: skip, advance: skip, stop: skip }),
  }
}
