import process from 'node:process'
import { vi } from 'vitest'
import { createPlainWriter } from './terminal/writer/plain-writer.ts'
import type { LoggerWriter } from './terminal/writer/logger-writer.ts'
import * as log from './terminal/log/log.ts'
import * as env from './terminal/env.ts'

/**
 * Draws the rich view as lines through `write`, so a test can read what a person at a terminal sees. clack puts no
 * blank line between blocks, so the one the plain writer adds is dropped.
 */
export function createRichLines(write: (line: string) => void): LoggerWriter {
  return { ...createPlainWriter((line) => write(line.replace(/^\n/, ''))), mode: 'rich' }
}

/**
 * Runs as on an interactive terminal, drawn as lines on `console.log`, without colors.
 */
export function useRichOutput(): Disposable {
  const spies = [
    vi.spyOn(env, 'isRichOutput').mockReturnValue(true),
    vi.spyOn(env, 'canUseTTY').mockReturnValue(false),
    vi.spyOn(log, 'writer').mockImplementation(() => createRichLines((line) => console.log(line))),
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true),
  ]
  // oxlint-disable-next-line typescript/unbound-method -- Kept to put it back, never called. It is missing outside a terminal.
  const { hasColors } = process.stdout
  process.stdout.hasColors = () => false

  return {
    [Symbol.dispose]() {
      for (const spy of spies) spy.mockRestore()
      process.stdout.hasColors = hasColors
    },
  }
}

/**
 * Runs as outside an interactive terminal, such as in CI.
 */
export function usePlainOutput(): Disposable {
  const spies = [vi.spyOn(env, 'isRichOutput').mockReturnValue(false), vi.spyOn(env, 'canUseTTY').mockReturnValue(false)]

  return {
    [Symbol.dispose]() {
      for (const spy of spies) spy.mockRestore()
    },
  }
}
