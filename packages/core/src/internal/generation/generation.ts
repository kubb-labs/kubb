import { hash } from 'node:crypto'
import { type Diagnostic, Diagnostics, eventName, getEventSource, type KubbEvent } from '../../index.ts'
import type { GenerationResult } from './generation-result.ts'

/**
 * The content fingerprint Studio compares builds by: the first 128 bits of the SHA-256, as 32 hex characters. Runner
 * generations and CI uploads must agree on it.
 */
export const hashOf = (content: string): string => hash('sha256', content).slice(0, 32)

/**
 * Folds error-severity diagnostics into one thrown error so logs name the failing plugin or pass. A failed git checkout
 * keeps its own diagnostic, since Studio reads the code to tell that the repository could not be read.
 */
export function generationFailure(diagnostics: ReadonlyArray<Diagnostic>): Error {
  const errors = Diagnostics.errors(diagnostics)
  const gitFailure = errors.find(({ code }) => code === Diagnostics.code.gitInputFailed)
  if (gitFailure) return new Diagnostics.Error(gitFailure)

  const reasons = errors.map((diagnostic) => (diagnostic.plugin ? `${diagnostic.plugin}: ${diagnostic.message}` : diagnostic.message))

  if (!reasons.length) return new Error('Generation failed')

  return new Error(`Generation failed: ${reasons.length} error${reasons.length === 1 ? '' : 's'}: ${reasons.join('; ')}`)
}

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
  const { duration, fileCount, status } = event.data

  return { ...source, duration, filesCreated: fileCount, status: status === 'failed' ? 'failed' : 'success' }
}
