import { relative } from 'node:path'
import { pluralize } from '../../ui/text.ts'
import type { LogStatus, WriterProgress } from '../types.ts'
import type { LoggerContext } from './context.ts'
import type { RunLog } from './runLog.ts'
import type { Spinner } from './spinner.ts'

export type ProgressOptions = { ctx: LoggerContext; spinner: Spinner; runLog: RunLog }

export type ProgressState = {
  progress: WriterProgress | null
  /** Whether this run keeps its files in memory, as a `kubb studio` run without `--allow-write` does. */
  inMemory: boolean
}

/** The progress bar over the file writes, which ends on the write step's heading. */
export class Progress {
  readonly state: ProgressState = { progress: null, inMemory: false }
  readonly #ctx: LoggerContext

  constructor({ ctx, spinner, runLog }: ProgressOptions) {
    this.#ctx = ctx
    const { writer, silent, human, text, onRun } = ctx
    const { state } = this
    if (silent || !human) {
      return
    }

    onRun('kubb:files:processing:start', ({ files }) => {
      spinner.stop()
      state.progress = writer.progress(files.length)
      state.progress.start(text(`${state.inMemory ? 'Generating' : 'Writing'} ${pluralize(files.length, 'file')}`))
    })

    onRun('kubb:files:processing:update', ({ files }) => {
      for (const { file, config } of files) {
        state.progress?.advance(`${state.inMemory ? 'Generating' : 'Writing'} ${relative(config.root, file.path)}`)
      }
    })

    onRun('kubb:files:processing:end', () => {
      const step = runLog.step('files')
      this.stop(step && runLog.heading(step), step?.status === 'failed' ? 'failed' : 'success')
      // The paths the run wrote, which only come with `--verbose`.
      const lines = step ? runLog.lines(step) : []
      if (lines.length) writer.block(lines)
    })
  }

  stop(message?: string, status: LogStatus = 'success'): void {
    const { progress } = this.state
    if (!progress) {
      return
    }
    this.state.progress = null
    if (message !== undefined && status === 'failed') {
      progress.error(this.#ctx.text(message))
      return
    }
    progress.stop(message === undefined ? '' : this.#ctx.text(message))
  }

  reset(): void {
    this.stop()
    this.state.inMemory = false
  }
}

export function createProgress(options: ProgressOptions): Progress {
  return new Progress(options)
}
