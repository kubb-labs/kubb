import { createEventReader } from '@internals/shared'
import { type Config, createRun, type Diagnostic, type KubbEvent, type Run, type SerializedEvent } from '@kubb/core'

export type EventFeed = {
  run: Run
  /** Sends one event the way core does, and resolves once `push` handled it. */
  send: (event: SerializedEvent, source?: Parameters<Run['emit']>[1]) => Promise<void>
  /** Starts the run of `config`. */
  start: (config: Config) => Promise<void>
  /** Sends a coded problem with its source. */
  report: (diagnostic: Diagnostic) => Promise<void>
  /** Ends the run of a config with `fileCount` files. */
  end: (result?: { fileCount?: number; errors?: number }) => Promise<void>
}

/** Feeds `push` the events of a run that the test sends, one at a time. */
export function createEventFeed(push: (event: KubbEvent) => Promise<void>): EventFeed {
  const run = createRun()
  const reader = createEventReader({ events: run.events, handle: push })
  const send: EventFeed['send'] = async (event, source) => {
    run.emit(event, source)
    await reader.caughtUp()
  }

  return {
    run,
    send,
    start: (config) => send({ type: 'kubb:start', data: { command: 'generate', name: config.name, plugins: config.plugins.length } }, config),
    report: (diagnostic) => send({ type: 'kubb:diagnostic', data: { ...diagnostic } }, diagnostic),
    end: ({ fileCount = 0, errors = 0 } = {}) =>
      send({ type: 'kubb:result', data: { duration: 12, status: errors ? 'failed' : 'success', fileCount, failedPlugins: 0, errors, warnings: 0 } }),
  }
}
