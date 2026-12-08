import type { LiteralUnion, ValueOf } from '@internals/utils'
import type { Config } from './types.ts'
import type { Diagnostic } from './diagnostics.ts'
import type { DiagnosticPosition } from './formatDiagnostic.ts'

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
 * A built-in reporter that renders a run's output, independent of the live logger view.
 *
 * - `cli` renders the per-config summary to the terminal (the default), in plain text for an AI coding agent.
 * - `json` writes a machine-readable report to stdout, for CI.
 * - `file` writes a config's diagnostics to `.kubb/kubb-<name>-<timestamp>.log`.
 * - `html` writes a browsable report directory to `.kubb/kubb-<name>-<timestamp>/`.
 */
export type ReporterName = 'cli' | 'json' | 'file' | 'html'

/**
 * Files attributed to the plugin that first added them.
 */
export type ReporterPluginFiles = Array<{
  /** Plugin name. */
  plugin: string
  /** Generated file paths. */
  files: Array<string>
}>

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
 * One config's outcome within a run, as handed to a {@link Reporter}.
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
   * `files` lists what a run would change, with `path` relative to `config.root` and `patch` with `--diff`.
   * `lockfile` says why formatted files cannot be compared: `missing`, or `disabled` by `--no-lockfile`.
   */
  check?: {
    changed: boolean
    files: Array<FileChange & { patch?: string }>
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
  /**
   * Files attributed to the plugin that first added them, when requested by a reporter.
   */
  pluginFiles?: ReporterPluginFiles
}

/**
 * Render settings passed alongside the {@link GenerationResult}. These are not part of the run
 * data, such as the output verbosity.
 */
export type ReporterContext = {
  /**
   * Output verbosity. Use the `logLevel` constants exported from `@kubb/core`
   * (`silent`, `error`, `warn`, `info`, `verbose`).
   */
  logLevel: ValueOf<typeof logLevel>
}

/**
 * Host-facing reporter, as installed onto a run. Unlike a Logger (the live TUI view), a reporter
 * never sees the hook emitter. `report` runs once per config. `drain`, when present, runs once
 * after the last config.
 */
export type Reporter = {
  /**
   * Display name, matching a {@link ReporterName} for the built-ins.
   */
  name: LiteralUnion<ReporterName>
  /**
   * Called once per config with that config's result and the render context.
   */
  report: (result: GenerationResult, context: ReporterContext) => void | Promise<void>
  /**
   * Runs once after the run's last config, on `kubb:lifecycle:end`. Only a reporter that collects
   * its configs' reports into one document, such as `json`, has one.
   */
  drain?: (context: ReporterContext) => void | Promise<void>
  /**
   * Drops the reports of a run that ended without `drain`, such as an aborted one. Hosts call it on
   * `kubb:lifecycle:start`, so a reporter reused in a long-lived process starts each run empty.
   */
  reset?: () => void
  /**
   * Whether the host should collect files from `kubb:plugin:end` hooks.
   */
  needsPluginFiles?: boolean
}

/**
 * Reporter definition passed to {@link createReporter}. `report` returns the value to collect for
 * this config (e.g. a built report), and the optional `drain` receives the collected reports to
 * emit as one document. `T` is inferred from `report`'s return type.
 */
export type UserReporter<T = void> = {
  name: LiteralUnion<ReporterName>
  /**
   * Whether the host should collect files from `kubb:plugin:end` hooks.
   */
  needsPluginFiles?: boolean
  report: (result: GenerationResult, context: ReporterContext) => T | Promise<T>
  drain?: (context: ReporterContext, reports: Array<T>) => void | Promise<void>
}

/**
 * Defines a reporter. The returned reporter buffers each value `report` returns in order and, when
 * the definition has a `drain`, hands the array to `drain` once and then clears it. `reset` clears it
 * too, for a run that ended without `drain`. Wiring the reporter onto the run's hooks is the
 * host's job, so the reporter only ever deals with a {@link GenerationResult}.
 *
 * @example
 * ```ts
 * import { createReporter, Diagnostics } from '@kubb/core'
 *
 * export const jsonReporter = createReporter({
 *   name: 'json',
 *   report(result) {
 *     return { status: Diagnostics.hasError(result.diagnostics) ? 'failed' : 'success', diagnostics: result.diagnostics }
 *   },
 *   drain(context, reports) {
 *     process.stdout.write(`${JSON.stringify(reports, null, 2)}\n`)
 *   },
 * })
 * ```
 */
export function createReporter<T = void>(reporter: UserReporter<T>): Reporter {
  const { name, needsPluginFiles, drain } = reporter
  const reports: Array<T> = []
  return {
    name,
    needsPluginFiles,
    async report(result, context) {
      const report = await reporter.report(result, context)
      if (drain) reports.push(report)
    },
    ...(drain && {
      async drain(context: ReporterContext) {
        await drain(context, reports.splice(0))
      },
      reset() {
        reports.length = 0
      },
    }),
  }
}
