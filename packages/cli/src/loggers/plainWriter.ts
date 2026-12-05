import { stripVTControlCharacters } from 'node:util'
import type { LoggerWriter } from './types.ts'

/**
 * Prefixes that stand in for the symbols clack draws, so plain output reads the same way.
 */
export const SYMBOLS = { info: 'ℹ', warn: '⚠', error: '✗', step: '◇' } as const

/**
 * Draws with one `write` call per line or block, without color, e.g. `console.error` so stdout
 * carries only JSON. Nothing animates, so a spinner prints its messages as lines. A block of
 * several lines, such as a summary, gets a blank line before and after it, so each block reads on
 * its own while single lines stay together.
 */
export function createPlainWriter(write: (line: string) => void): LoggerWriter {
  let previous: 'none' | 'line' | 'block' = 'none'
  const print = (text: string) => {
    const kind = text.includes('\n') ? 'block' : 'line'
    const gap = previous === 'block' || (kind === 'block' && previous === 'line')
    previous = kind
    write(stripVTControlCharacters(gap ? `\n${text}` : text))
  }

  return {
    mode: 'plain',
    group: print,
    groupEnd: print,
    step: (text) => print(`${SYMBOLS.step} ${text}`),
    info: print,
    success: print,
    warn: print,
    error: (text) => print(`${SYMBOLS.error} ${text}`),
    block: (lines) => print(lines.join('\n')),
    raw: (lines) => print(lines.join('\n')),
    diagnostic: (lines) => print(lines.join('\n')),
    update: (lines, title) => print([title, ...lines].join('\n')),
    spinner: () => ({
      start: print,
      message: print,
      clear: () => {},
      stop: (text) => text && print(text),
      error: (text) => print(`${SYMBOLS.error} ${text}`),
    }),
    progress: () => ({
      start: print,
      advance: print,
      stop: (text) => text && print(text),
    }),
  }
}
