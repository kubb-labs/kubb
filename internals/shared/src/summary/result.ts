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
 * How many files a run added, modified, and deleted, and how many lines it added and deleted across them.
 */
export type FileChanges = {
  added: number
  modified: number
  deleted: number
  additions: number
  deletions: number
}

/**
 * What a run did to one generated file.
 */
export type FileStatus = 'added' | 'modified' | 'deleted'

/**
 * One generated file a run added, modified, or deleted, with the lines it added and deleted.
 */
export type FileChange = {
  path: string
  status: FileStatus
  additions: number
  deletions: number
}

/**
 * One changed file as the plain summary prints it: the status, the path, and the line counts. Kubb Studio prints the
 * same rows.
 *
 * @example
 * `formatFileRow({ path: 'src/gen/pet.ts', status: 'modified', additions: 2, deletions: 1 }) // 'modified  src/gen/pet.ts  +2 -1'`
 */
export function formatFileRow(file: FileChange): string {
  return `${file.status.padEnd(8)}  ${file.path}  +${file.additions} -${file.deletions}`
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
   * Changes compared with the output before this run, when the host collected them.
   * Line totals include added and deleted files.
   */
  fileChanges?: FileChanges
  /**
   * The files counted in `fileChanges`, when the host collected them. Unchanged files are left out.
   */
  changedFiles?: Array<FileChange>
  /**
   * The result previews generation without writing output.
   */
  dryRun?: boolean
  /**
   * Set by `kubb generate --check`. `changed` is `true` when the output on disk is out of date, and
   * `files` lists what a run would change, with `path` relative to `config.root`.
   * `lockfile` says why formatted files cannot be compared: `missing`, or `disabled` by `--no-lockfile`.
   */
  check?: {
    changed: boolean
    files: Array<FileChange>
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
   * `process.hrtime()` snapshot taken when this config started generating.
   */
  hrStart: [number, number]
}
