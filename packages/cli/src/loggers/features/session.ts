import process from 'node:process'
import { styleText } from 'node:util'
import { formatMs, getElapsedMs } from '@internals/utils'
import { Diagnostics, logLevel as logLevelMap } from '@kubb/core'
import { toPermissionFlag } from '../../commands/shared.ts'
import { pluralize } from '../../ui/text.ts'
import { clock, type LoggerContext } from './context.ts'
import type { Spinner } from './spinner.ts'

/** One line of a Studio session's run log: the time, the command, who asked for it, and how it ended. */
function formatRunLine({ command, result, requestedBy }: { command: string; result: string; requestedBy?: string }): string {
  const by = requestedBy ? `${styleText('dim', `by ${requestedBy}`.padEnd(16))} ` : ''
  return `${styleText('dim', clock())}  ${command.padEnd(10)} ${by}${result}`
}

export type SessionOptions = { ctx: LoggerContext; spinner: Spinner }

/**
 * A `kubb studio` session. It emits these on the same emitter as its generations, so one logger
 * renders the whole command: the connection, then one run line per command.
 */
class Session {
  // The last generation's outcome, for the run line `studio:command` prints after it.
  #run: { fileCount: number; ms: number; errors: number } | null = null

  constructor({ ctx, spinner }: SessionOptions) {
    const { writer, silent, human, logLevel, text, hooks } = ctx

    hooks.hook('studio:disconnected', ({ code, reason }) => {
      if (logLevel < logLevelMap.warn) {
        return
      }

      spinner.stop()
      // 4002 and 4004 are `RunnerCloseCode.SUPERSEDED` and `STOPPED`, spelled out because `@kubb/studio` is an optional peer.
      if (code === 4002) {
        writer.warn(text('⚠ Another process connected to Kubb Studio as this runner, so this one stopped'))
        return
      }
      if (code === 4004) {
        writer.warn(text('⚠ Stopped from Kubb Studio. The pairing stays, so `kubb studio start` connects again'))
        return
      }
      writer.warn(text(`⚠ Kubb Studio ended the session (${reason || `code ${code}`})`))
    })

    hooks.hook('studio:warn', ({ message, permission }) => {
      if (logLevel < logLevelMap.warn) {
        return
      }
      const remedy = permission ? `; pass ${toPermissionFlag(permission)} to allow it` : ''
      // A warning drawn under a running spinner leaves a stale spinner frame above it, so it pauses the spinner like a run line does.
      const paused = spinner.active
      spinner.stop()
      writer.warn(text(`⚠ ${message}${remedy}`))
      if (paused) spinner.start('Ready for runs')
    })

    // Unguarded, like `kubb:error`: a failure stays visible even at silent.
    hooks.hook('studio:error', ({ error }) => {
      if (spinner.active) {
        spinner.stop(error.message, 'failed')
        return
      }
      writer.error(text(error.message))
    })

    if (silent) {
      return
    }

    hooks.hook('studio:connected', ({ url, versions: { studio, kubb, runner } }) => {
      ctx.session = human
      spinner.stop()
      // The runtime version shows only when it differs from the host's.
      const versions = [`v${runner}`, kubb !== runner ? `runtime v${kubb}` : undefined, `Studio v${studio}`].filter(Boolean).join(' · ')
      writer.success(text(`✓ Connected to ${styleText('cyan', url)} ${styleText('dim', `· ${versions}`)}`))
      spinner.start('Ready for runs')
    })

    hooks.hook('kubb:generation:start', () => {
      if (ctx.session) spinner.message(text('Generating'))
    })

    hooks.hook('kubb:generation:end', ({ diagnostics = [], filesCreated = 0, status, hrStart = process.hrtime() }) => {
      this.#run = { fileCount: filesCreated, ms: getElapsedMs(hrStart), errors: status === 'failed' ? Diagnostics.count(diagnostics).errors : 0 }
    })

    hooks.hook('studio:command', ({ command, info, requestedBy, failed }) => {
      spinner.stop()
      const run = this.#run
      const took = command === 'generate' && run ? `${pluralize(run.fileCount, 'file')} in ${formatMs(run.ms)} ` : ''
      const result = failed
        ? `${styleText('red', '✖')} ${run?.errors ? pluralize(run.errors, 'error') : 'failed'}, see Studio`
        : `${styleText('green', '✓')} ${took}${styleText('dim', `(${info})`)}`
      writer.info(formatRunLine({ command, requestedBy, result }))
      this.#run = null
      spinner.start('Ready for runs')
    })

    hooks.hook('studio:reconnecting', ({ delayMs }) => {
      spinner.stop()
      writer.info(text(styleText('dim', `Retrying connection to Kubb Studio in ${formatMs(delayMs)}`)))
    })
  }
}

export function createSession(options: SessionOptions): Session {
  return new Session(options)
}
