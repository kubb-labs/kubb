import { styleText } from 'node:util'
import * as clack from '@clack/prompts'
import { exitCode } from '../utils/exit-code.ts'
import type { LoggerWriter, WriterSpinner } from './logger-writer.ts'

function createSpinner(): WriterSpinner {
  const spinner = clack.spinner()
  // clack ends the process with code 0 on Ctrl+C while a spinner shows, which a script reads as a finished run.
  const failCanceledRun = (code: number) => {
    if (code === 0) process.exitCode = exitCode.sigint
  }
  const end = (draw: () => void) => {
    process.off('exit', failCanceledRun)
    draw()
  }

  return {
    start: (text) => {
      process.off('exit', failCanceledRun).once('exit', failCanceledRun)
      spinner.start(text)
    },
    message: (text) => spinner.message(text),
    clear: () => end(() => spinner.clear()),
    stop: (text) => end(() => spinner.stop(text)),
    error: (text) => end(() => spinner.error(text)),
  }
}

/**
 * Draws with clack for local development: a gutter bar per group, animated steps, and a progress
 * bar for the writes.
 */
export const clackWriter: LoggerWriter = {
  mode: 'rich',
  group: (title) => clack.intro(title),
  groupEnd: (text) => clack.outro(text),
  step: (text) => clack.log.step(text, { spacing: 0 }),
  info: (text) => clack.log.info(text),
  success: (text) => clack.log.success(text),
  warn: (text) => clack.log.warn(text),
  error: (text) => clack.log.error(text),
  block: (lines) => clack.log.message(lines, { spacing: 0 }),
  // A subprocess's output is not Kubb's tree, so it goes out past clack and its gutter bar. The
  // step above it is already stopped by the time this runs.
  raw: (lines) => console.log(styleText('dim', lines.join('\n'))),
  // The diagnostic carries its own code and indented rows, so clear clack's gutter and bar and let
  // the block stand on its own.
  diagnostic: (lines) => clack.log.message(lines, { symbol: '', secondarySymbol: '' }),
  update: (lines, title) =>
    clack.box(lines.join('\n'), title, {
      width: 'auto',
      formatBorder: (border: string) => styleText('yellow', border),
      rounded: true,
      withGuide: false,
      contentAlign: 'center',
      titleAlign: 'center',
    }),
  spinner: createSpinner,
}
