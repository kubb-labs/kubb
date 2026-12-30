import { styleText } from 'node:util'
import { formatMs } from '@internals/utils'
import { eventName, type KubbEvent } from '@kubb/core'
import type { RunnerEvent, StudioEvent } from '@kubb/studio'
import { logLevel as logLevelMap } from '@internals/shared'
import { toFlag } from '../../commands/shared.ts'
import { pluralize } from '../../ui/text.ts'
import { clock, type LoggerContext } from './context.ts'
import type { Spinner } from './spinner.ts'

/** One line of a Studio session's run log: the time, the request, who sent it, and how it ended. */
function formatRunLine({ request, result, requestedBy }: { request: string; result: string; requestedBy?: string }): string {
  const by = requestedBy ? `${styleText('dim', `by ${requestedBy}`.padEnd(16))} ` : ''
  return `${styleText('dim', clock())}  ${request.padEnd(10)} ${by}${result}`
}

export type SessionOptions = { ctx: LoggerContext; spinner: Spinner }

type EventData<TType extends RunnerEvent['type']> = (RunnerEvent & { type: TType })['data']

/**
 * A `kubb studio` session. Its events arrive in between the events of its generations, so one logger renders the whole
 * command: the connection, then one run line per command.
 */
class Session {
  readonly #ctx: LoggerContext
  readonly #spinner: Spinner
  // The last generation's outcome, for the run line that `studio:request:done` prints after it.
  #run: { fileCount: number; ms: number; errors: number } | null = null

  constructor({ ctx, spinner }: SessionOptions) {
    this.#ctx = ctx
    this.#spinner = spinner
  }

  push(event: StudioEvent): void {
    if (event.type === eventName.studioMessage) this.#message(event.data)
    if (event.type === eventName.studioDisconnected) this.#disconnected(event.data)
    if (this.#ctx.silent) return

    if (event.type === eventName.studioConnected) this.#connected(event.data)
    if (event.type === eventName.studioRequestDone) this.#printRun(event.data)
    if (event.type === eventName.studioReconnecting) this.#reconnecting(event.data)
  }

  /** Reads an event of a generation, for the run line under it. */
  pushRun({ type, data }: KubbEvent): void {
    if (type === eventName.runStart && this.#ctx.session) this.#spinner.message(this.#ctx.text('Generating'))
    if (type === eventName.runDone) {
      this.#run = { fileCount: data.fileCount ?? 0, ms: data.duration, errors: data.status === 'failed' ? data.errors : 0 }
    }
  }

  #message(data: EventData<'studio:message'>): void {
    // A failure stays visible even at silent.
    if (data.level === 'error') {
      this.#fail(data)
      return
    }
    if (this.#ctx.logLevel >= logLevelMap.warn) this.#warn(data)
  }

  #disconnected({ code, reason }: EventData<'studio:disconnected'>): void {
    const { logLevel, writer, text } = this.#ctx
    if (logLevel < logLevelMap.warn) return

    this.#spinner.stop()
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
  }

  #warn({ message, permission }: EventData<'studio:message'>): void {
    const remedy = permission ? `; pass ${toFlag(permission)} to allow it` : ''
    // A warning drawn under a running spinner leaves a stale spinner frame above it, so it pauses the spinner like a run line does.
    const paused = this.#spinner.active
    this.#spinner.stop()
    this.#ctx.writer.warn(this.#ctx.text(`⚠ ${message}${remedy}`))
    if (paused) this.#spinner.start('Ready for runs')
  }

  #fail({ message }: EventData<'studio:message'>): void {
    if (this.#spinner.active) {
      this.#spinner.stop(message, 'failed')
      return
    }
    this.#ctx.writer.error(this.#ctx.text(message))
  }

  #connected({ url, versions: { studio, kubb, runner } }: EventData<'studio:connected'>): void {
    const { human, writer, text } = this.#ctx
    this.#ctx.session = human
    this.#spinner.stop()
    // The runtime version shows only when it differs from the host's.
    const versions = [`v${runner}`, kubb !== runner ? `runtime v${kubb}` : undefined, `Studio v${studio}`].filter(Boolean).join(' · ')
    writer.success(text(`✓ Connected to ${styleText('cyan', url)} ${styleText('dim', `· ${versions}`)}`))
    this.#spinner.start('Ready for runs')
  }

  #printRun({ request, info, requestedBy, status }: EventData<'studio:request:done'>): void {
    const run = this.#run
    this.#run = null
    this.#spinner.stop()
    const took = request === 'generate' && run ? `${pluralize(run.fileCount, 'file')} in ${formatMs(run.ms)} ` : ''
    const result =
      status === 'success'
        ? `${styleText('green', '✓')} ${took}${styleText('dim', `(${info})`)}`
        : `${styleText('red', '✖')} ${run?.errors ? pluralize(run.errors, 'error') : 'failed'}, see Studio`
    this.#ctx.writer.info(formatRunLine({ request, requestedBy, result }))
    this.#spinner.start('Ready for runs')
  }

  #reconnecting({ delayMs }: EventData<'studio:reconnecting'>): void {
    this.#spinner.stop()
    this.#ctx.writer.info(this.#ctx.text(styleText('dim', `Retrying connection to Kubb Studio in ${formatMs(delayMs)}`)))
  }
}

export type { Session }

export function createSession(options: SessionOptions): Session {
  return new Session(options)
}
