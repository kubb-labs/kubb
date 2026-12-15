import { styleText } from 'node:util'
import { type Hookable, type KubbHooks, logLevel as logLevelMap } from '@kubb/core'
import type { LoggerWriter } from '../types.ts'

/**
 * What `installLogger` shares with its features: the writer, the verbosity flags, and the two
 * run-wide flags a feature flips for the others to read.
 */
export type LoggerContext = {
  hooks: Hookable<KubbHooks>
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
  /** Registers a per-run hook. In a Studio session the run line stands for the whole run, so these stay quiet. */
  onRun: <Name extends keyof KubbHooks & string>(name: Name, fn: (...args: KubbHooks[Name]) => unknown) => () => void
}

export type LoggerContextOptions = { hooks: Hookable<KubbHooks>; writer: LoggerWriter; logLevel: number }

export function createFeatureContext(options: LoggerContextOptions): LoggerContext {
  return new FeatureContext(options)
}

/**
 * The context `createFeatureContext` returns. `session` and `groupOpen` stay plain fields, since features flip them for each other.
 */
class FeatureContext implements LoggerContext {
  readonly hooks: Hookable<KubbHooks>
  readonly writer: LoggerWriter
  readonly logLevel: number
  readonly silent: boolean
  readonly human: boolean
  session = false
  groupOpen = false

  constructor({ hooks, writer, logLevel }: LoggerContextOptions) {
    this.hooks = hooks
    this.writer = writer
    this.logLevel = logLevel
    this.silent = logLevel <= logLevelMap.silent
    this.human = writer.mode === 'rich'
  }

  text = (message: string): string => (this.logLevel >= logLevelMap.verbose ? `${styleText('dim', `[${clock()}]`)} ${message}` : message)

  line: LoggerContext['line'] = (symbol, message, info) => this.text([symbol, message, info && styleText('dim', info)].filter(Boolean).join(' '))

  onRun: LoggerContext['onRun'] = (name, fn) => this.hooks.hook(name, (...args) => (this.session ? undefined : fn(...args)))
}

/** `HH:MM:SS` in 24-hour time. */
export function clock(date = new Date()): string {
  return date.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
