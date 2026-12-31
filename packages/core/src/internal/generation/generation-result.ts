import type { Config, Diagnostic, DiagnosticPosition } from '../../index.ts'

/**
 * Numeric log-level thresholds used internally to compare verbosity.
 *
 * Higher numbers are more verbose.
 */
export const logLevel = {
  silent: 0,
  info: 1,
  verbose: 2,
} as const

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
