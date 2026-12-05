import { SYMBOLS } from './plainWriter.ts'
import type { LoggerWriter } from './types.ts'

const skip = () => {}

/**
 * Draws for an AI coding agent: each config's summary and the problems outside a build, as plain lines with a blank
 * line between them. Steps, progress, plugin timings, and the update notice cost an agent tokens without telling it
 * anything, so they are left out.
 *
 * @example
 * `installReporters({ hooks, logLevel, reporters, writer: createAgentWriter((line) => console.log(line)) })`
 */
export function createAgentWriter(write: (line: string) => void): LoggerWriter {
  let blocks = 0

  return {
    mode: 'agent',
    group: skip,
    groupEnd: skip,
    step: skip,
    info: skip,
    success: skip,
    warn: skip,
    error: (text) => write(`${SYMBOLS.error} ${text}`),
    block: skip,
    raw: skip,
    diagnostic: (lines) => write([...(blocks++ ? [''] : []), ...lines].join('\n')),
    update: skip,
    spinner: () => ({ start: skip, message: skip, clear: skip, stop: skip, error: skip }),
    progress: () => ({ start: skip, advance: skip, stop: skip }),
  }
}
