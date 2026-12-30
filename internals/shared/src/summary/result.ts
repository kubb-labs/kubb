import type { Config, Diagnostic, DiagnosticPosition } from '@kubb/core'

/**
 * Numeric log-level thresholds used internally to compare verbosity.
 *
 * Higher numbers are more verbose.
 */
export const logLevel = {
  silent: Number.NEGATIVE_INFINITY,
  error: 0,
  warn: 1,
  info: 3,
  verbose: 4,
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
 * A changed file with the lines a run would add and delete. Only a run that writes nothing counts them: `--check`,
 * `--dry-run`, and a dry run from Kubb Studio.
 */
export type FileChange = ChangedFile & {
  additions: number
  deletions: number
}

/**
 * One changed file as the plain summary prints it: the status, the path, and the line counts when it has them. Kubb
 * Studio prints the same rows.
 *
 * @example
 * `formatFileRow({ path: 'src/gen/pet.ts', status: 'modified', additions: 2, deletions: 1 }) // 'modified  src/gen/pet.ts  +2 -1'`
 */
export function formatFileRow(file: ChangedFile | FileChange): string {
  const row = `${file.status.padEnd(8)}  ${file.path}`

  return 'additions' in file ? `${row}  +${file.additions} -${file.deletions}` : row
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
  filesUnchanged?: number
  /** Unchanged files that match only through `kubb-lock.json`, such as formatted files. */
  filesFromLockfile?: number
  /**
   * The files that differ from the output before this run, when the host compared them.
   */
  changedFiles?: Array<ChangedFile | FileChange>
  /**
   * The result previews generation without writing output.
   */
  dryRun?: boolean
  /**
   * Set by `kubb generate --check`, which finds the output out of date when `changedFiles` holds a file.
   * `lockfile` says why formatted files cannot be compared: `missing`, or `disabled` by `--no-lockfile`.
   */
  check?: {
    lockfile?: 'missing' | 'disabled'
  }
  status: 'success' | 'failed'
  /**
   * Where each located diagnostic sits in the input file, when the host resolved it.
   */
  diagnosticPositions?: ReadonlyMap<Diagnostic, DiagnosticPosition>
  /**
   * The Kubb version and the installed version of each extension package, when the host read them.
   */
  versions?: Versions
  /**
   * Milliseconds the config took to generate.
   */
  duration: number
}
