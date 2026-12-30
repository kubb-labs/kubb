import { type Diagnostic, Diagnostics, eventName, getEventSource, type KubbEvent } from '@kubb/core'
import type { GenerationResult } from './summary/result.ts'

/**
 * The result of a config, from the `kubb:run:done` of a run in this process. `undefined` for any other event, and for one
 * read from JSON.
 *
 * @example
 * ```ts
 * const result = toGenerationResult(event)
 * if (result) printSummary(result, { logLevel: logLevel.info })
 * ```
 */
export function toGenerationResult(event: KubbEvent): GenerationResult | undefined {
  const source = event.type === eventName.runDone && getEventSource(event)
  if (!source) return undefined
  const { duration, fileCount = 0, status } = event.data

  return { ...source, duration, filesCreated: fileCount, status: status === 'failed' ? 'failed' : 'success' }
}

/**
 * The diagnostic behind an event of a run in this process, or `undefined` for an event that reports no problem. An
 * uncoded problem travels as an error message, so its error is turned back into one.
 *
 * @example
 * `const problem = toProblem(event)`
 */
export function toProblem(event: KubbEvent): Diagnostic | undefined {
  if (event.type === eventName.diagnostic) return getEventSource(event)
  if (event.type !== eventName.message) return undefined
  const error = getEventSource(event)

  return error && Diagnostics.from(error)
}
