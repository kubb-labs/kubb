import { stripVTControlCharacters } from 'node:util'
import type { LoggerWriter } from './types.ts'

/**
 * Prefixes that stand in for the symbols clack draws, so plain output reads the same way.
 */
export const SYMBOLS = { info: 'ℹ', warn: '⚠', error: '✗', step: '◇' } as const

/**
 * Draws through `write`, such as `console.error` so stdout carries only JSON, one call per line
 * or block and without color. Nothing animates, so a spinner prints its messages as lines. A block of
 * several lines, such as a summary, gets a blank line before and after it, so each block reads on
 * its own while single lines stay together.
 */
export function createPlainWriter(write: (line: string) => void): LoggerWriter {
  return new PlainWriter(write)
}

/**
 * The writer `createPlainWriter` returns. Its members are arrow functions, so a caller can spread it or pass one on.
 */
class PlainWriter implements LoggerWriter {
  readonly mode = 'plain' as const
  readonly #write: (line: string) => void
  #previous: 'line' | 'block' | undefined

  constructor(write: (line: string) => void) {
    this.#write = write
  }

  #print = (text: string): void => {
    const kind = text.includes('\n') ? 'block' : 'line'
    const gap = this.#previous === 'block' || (kind === 'block' && this.#previous === 'line')
    this.#previous = kind
    this.#write(stripVTControlCharacters(gap ? `\n${text}` : text))
  }

  group = this.#print
  groupEnd = this.#print
  info = this.#print
  success = this.#print
  warn = this.#print
  step: LoggerWriter['step'] = (text) => this.#print(`${SYMBOLS.step} ${text}`)
  error: LoggerWriter['error'] = (text) => this.#print(`${SYMBOLS.error} ${text}`)
  block: LoggerWriter['block'] = (lines) => this.#print(lines.join('\n'))
  raw: LoggerWriter['raw'] = (lines) => this.#print(lines.join('\n'))
  diagnostic: LoggerWriter['diagnostic'] = (lines) => this.#print(lines.join('\n'))
  update: LoggerWriter['update'] = (lines, title) => this.#print([title, ...lines].join('\n'))
  spinner: LoggerWriter['spinner'] = () => ({
    start: this.#print,
    message: this.#print,
    clear: () => {},
    stop: (text) => text && this.#print(text),
    error: (text) => this.#print(`${SYMBOLS.error} ${text}`),
  })
  progress: LoggerWriter['progress'] = () => ({
    start: this.#print,
    advance: this.#print,
    stop: (text) => text && this.#print(text),
  })
}
