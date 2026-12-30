import process from 'node:process'
import { type Config, type Diagnostic, Diagnostics, getEventSource, type KubbEvent } from '@kubb/core'
import type { GenerationResult } from './summary/result.ts'

type Recording = { config: Config; diagnostics: Array<Diagnostic>; filesUnchanged: number }

class ResultRecorder {
  #recording: Recording | undefined

  /**
   * Reads one event of a run in this process. Returns the result of a config once its `kubb:result` comes in.
   */
  push(event: KubbEvent): GenerationResult | undefined {
    if (event.type === 'kubb:start') {
      const config = getEventSource(event)
      this.#recording = config && { config, diagnostics: [], filesUnchanged: 0 }
    }
    if (!this.#recording) return undefined
    if (event.type !== 'kubb:result') {
      this.#record({ event, recording: this.#recording })
      return undefined
    }

    const recording = this.#recording
    this.#recording = undefined

    const { duration, fileCount = 0, status } = event.data

    return { ...recording, hrStart: startedBefore(duration), filesCreated: fileCount, status: status === 'failed' ? 'failed' : 'success' }
  }

  #record({ event, recording }: { event: KubbEvent; recording: Recording }): void {
    if (event.type === 'kubb:step:end' && event.data.step === 'files') recording.filesUnchanged = event.data.unchanged ?? 0
    if (event.type === 'kubb:action:end' && event.data.kind === 'plugin') {
      const { name = '', duration = 0 } = event.data
      recording.diagnostics.push(Diagnostics.performance({ plugin: name, duration }))
    }
    const problem = toProblem(event)
    if (problem) recording.diagnostics.push(problem)
  }
}

// The `process.hrtime` of `duration` milliseconds ago. A slow reader gets the events late, so it cannot time them itself.
function startedBefore(duration: number): [number, number] {
  const start = process.hrtime.bigint() - BigInt(Math.round(duration * 1e6))

  return [Number(start / 1_000_000_000n), Number(start % 1_000_000_000n)]
}

/**
 * The diagnostic behind an event of a run in this process, or `undefined` for an event that reports no problem. An
 * uncoded problem travels as an error message, so its error is turned back into one.
 *
 * @example
 * `const problem = toProblem(event)`
 */
export function toProblem(event: KubbEvent): Diagnostic | undefined {
  if (event.type === 'kubb:diagnostic') return getEventSource(event)
  if (event.type !== 'kubb:message') return undefined
  const error = getEventSource(event)

  return error && Diagnostics.from(error)
}

export type { ResultRecorder }

/**
 * Adds the events of a run up to one {@link GenerationResult} per config, which `printSummary` renders.
 *
 * @example
 * ```ts
 * const recorder = createResultRecorder()
 * for await (const event of run.events) {
 *   const result = recorder.push(event)
 *   if (result) printSummary(result, { logLevel: logLevel.info })
 * }
 * ```
 */
export function createResultRecorder(): ResultRecorder {
  return new ResultRecorder()
}
