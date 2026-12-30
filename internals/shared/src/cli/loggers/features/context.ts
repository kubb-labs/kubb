import { styleText } from 'node:util'
import { logLevel as logLevelMap } from '../../../summary/result.ts'
import type { LoggerWriter } from '../types.ts'

/**
 * What the logger shares with its features: the writer, the verbosity flags, and the two run-wide
 * flags a feature flips for the others to read.
 */
export type LoggerContext = {
  writer: LoggerWriter
  logLevel: number
  silent: boolean
  /** A person at an interactive terminal, who gets the live view. Anyone else gets the plain summary. */
  human: boolean
  /** Set once a rich `kubb studio` session connects: each run then shows as one line. */
  session: boolean
  /** Whether a config's group is open, so a problem can wait for its end. */
  groupOpen: boolean
  /** Prefixes a `[HH:MM:SS]` timestamp at verbose and above. */
  text: (message: string) => string
  /** `✓ message info`, with the info dimmed. */
  line: (symbol: string, message: string, info?: string) => string
}

export type LoggerContextOptions = { writer: LoggerWriter; logLevel: number }

export function createLoggerContext({ writer, logLevel }: LoggerContextOptions): LoggerContext {
  const text = (message: string) => (logLevel >= logLevelMap.verbose ? `${styleText('dim', `[${clock()}]`)} ${message}` : message)

  return {
    writer,
    logLevel,
    silent: logLevel <= logLevelMap.silent,
    human: writer.mode === 'rich',
    session: false,
    groupOpen: false,
    text,
    line: (symbol, message, info) => text([symbol, message, info && styleText('dim', info)].filter(Boolean).join(' ')),
  }
}

/** `HH:MM:SS` in 24-hour time. */
export function clock(date = new Date()): string {
  return date.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
