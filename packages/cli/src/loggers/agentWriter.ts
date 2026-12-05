import { stripVTControlCharacters } from 'node:util'
import { SYMBOLS } from './plainWriter.ts'
import type { LoggerWriter } from './types.ts'

const skip = () => {}

/**
 * Draws for an AI coding agent: each config's summary, the warnings and failed command output after it, and the
 * problems outside a build, as blocks of plain lines without color, with a blank line between them. Steps, progress,
 * plugin timings, and the update notice cost an agent tokens without telling it anything, so they are left out.
 *
 * @example
 * `installReporters({ hooks, logLevel, reporters, writer: createAgentWriter((line) => console.log(line)) })`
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
