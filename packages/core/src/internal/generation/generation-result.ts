import { Diagnostics } from '../../diagnostics/diagnostics.ts'
import { eventName } from '../../run/events.ts'
import type { Config, Diagnostic, DiagnosticPosition, RunEvent } from '../../index.ts'

/**
 * What a run did to one generated file.
 */
export type FileStatus = 'added' | 'modified' | 'deleted'

/**
 * One generated file a run added, modified, or deleted.
 */
export type ChangedFile = {
  path: string
  status: FileStatus
}

/**
 * The Kubb version and the installed version of each extension package, keyed by package name.
 *
 * @example
 * `{ kubb: '5.31.0', packages: { '@kubb/plugin-ts': '5.31.0' } }`
 */
export type Versions = {
  kubb: string
  packages: Record<string, string>
}

/**
 * One config's outcome within a run, which the CLI summary renders.
 */
export type GenerationResult = {
  config: Config
  /**
   * Diagnostics collected while generating this config.
   */
  diagnostics: Array<Diagnostic>
  /**
   * Number of generated files for this config, including unchanged files.
   */
  filesCreated: number
  /**
   * Number of generated files whose content matches the previous output.
   */
  filesUnchanged?: number | undefined
  /**
   * The files that differ from the output before this run, when the host compared them.
   */
  changedFiles?: Array<ChangedFile> | undefined
  status: 'success' | 'failed'
  /**
   * Where each located diagnostic sits in the input file, when the host resolved it.
   */
  diagnosticPositions?: ReadonlyMap<Diagnostic, DiagnosticPosition> | undefined
  /**
   * The Kubb version and the installed version of each extension package, when the host read them.
   */
  versions?: Versions | undefined
  /**
   * Milliseconds the config took to generate.
   */
  duration: number
}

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
export function toGenerationResult(event: RunEvent): GenerationResult | undefined {
  const source = event.type === eventName.runDone && event.source
  if (!source) return undefined
  const { duration, fileCount, status } = event.data

  return { ...source, duration, filesCreated: fileCount, status: status === 'failed' ? 'failed' : 'success' }
}
