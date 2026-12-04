import { isAbsolute, relative, resolve } from 'node:path'
import { getElapsedMs } from '@internals/utils'
import { host } from '../host.ts'
import type { ChangedFile, GenerationResult } from '../createReporter.ts'
import { type Diagnostic, Diagnostics } from '../diagnostics.ts'
import type { SerializedDiagnostic } from '../formatDiagnostic.ts'
import { resolveKubbDir } from '../storages/kubbStorage.ts'
import type { Config } from '../types.ts'
import { getOutputDir } from '../outputPaths.ts'

/**
 * The `.kubb` folder and file name a reporter writes to; the sanitized name keeps the file inside the folder.
 */
export function reportTarget(config: Config): { dir: string; name: string } {
  const name = config.name?.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
  return {
    dir: resolveKubbDir(resolve(host.cwd(), '.kubb')),
    name: ['kubb', name, Date.now()].filter(Boolean).join('-'),
  }
}

/**
 * One plugin's elapsed time, derived from a `performance` diagnostic.
 */
export type ReportTiming = {
  plugin: string
  durationMs: number
}

/**
 * The normalized result of generating one config, shared by every reporter. Each reporter renders
 * the same {@link Report} in its own format (the `cli` summary, the `json` document, the `file`
 * log), so they always agree on the numbers. Build it with {@link buildReport}.
 */
export type Report = {
  /**
   * The config name, or an empty string when it is unnamed.
   */
  name: string
  status: 'success' | 'failed'
  plugins: {
    passed: number
    /**
     * Names of the plugins that failed.
     */
    failed: Array<string>
    total: number
  }
  counts: {
    errors: number
    warnings: number
    infos: number
  }
  filesCreated: number
  /**
   * Generated files whose content matches the previous output.
   */
  filesUnchanged: number
  /** Unchanged files that match only through `kubb-lock.json`. */
  filesFromLockfile: number
  fileChanges?: GenerationResult['fileChanges']
  /**
   * The added, modified, and deleted files, sorted by path, with `path` relative to `config.root`.
   * Left out when the host did not count the changes, and with `--check`, which lists them in `check.files`.
   */
  files?: Array<ChangedFile>
  dryRun?: boolean
  check?: GenerationResult['check']
  /**
   * The Kubb version and the installed version of each extension package. Left out when the host did not read them.
   */
  versions?: GenerationResult['versions']
  /**
   * Wall-clock time spent generating this config, in milliseconds.
   */
  durationMs: number
  /**
   * Absolute output directory the files were written to.
   */
  output: string
  /**
   * Per-plugin durations, slowest first.
   */
  timings: Array<ReportTiming>
  /**
   * The build problems, serialized to their JSON-safe fields plus a `docsUrl`.
   */
  diagnostics: Array<SerializedDiagnostic>
}

/** The changed files with paths relative to `root`, sorted by path. */
function toReportFiles({ files, root }: { files: ReadonlyArray<ChangedFile>; root: string }): Array<ChangedFile> {
  return files.map((file) => ({ ...file, path: isAbsolute(file.path) ? relative(root, file.path) : file.path })).sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * Builds the normalized {@link Report} for one config from its {@link GenerationResult}. Splits the
 * diagnostics into problems and per-plugin timings (slowest first) and derives the plugin and issue
 * counts, so every reporter renders the same data.
 */
export function buildReport(result: GenerationResult): Report {
  const { config, diagnostics, filesCreated, filesUnchanged = 0, filesFromLockfile = 0, status, hrStart } = result

  const failed = Diagnostics.failedPlugins(diagnostics)
  const total = config.plugins?.length ?? 0
  const counts = Diagnostics.count(diagnostics)
  const problems = diagnostics.filter(Diagnostics.isProblem)
  const timings = diagnostics
    .filter(Diagnostics.isPerformance)
    .sort((a, b) => b.duration - a.duration)
    .map((diagnostic) => ({ plugin: diagnostic.plugin, durationMs: diagnostic.duration }))

  return {
    name: config.name ?? '',
    status,
    // A failed run without timings stopped before any plugin ran, such as on an invalid plugin entry.
    plugins: { passed: status === 'failed' && timings.length === 0 ? 0 : total - failed.length, failed, total },
    counts,
    filesCreated,
    filesUnchanged,
    filesFromLockfile,
    fileChanges: result.fileChanges,
    ...(result.changedFiles && !result.check ? { files: toReportFiles({ files: result.changedFiles, root: resolve(config.root ?? '.') }) } : {}),
    dryRun: result.dryRun,
    check: result.check,
    ...(result.versions ? { versions: result.versions } : {}),
    durationMs: getElapsedMs(hrStart),
    output: getOutputDir(config),
    timings,
    diagnostics: problems.map((diagnostic) => Diagnostics.serialize(diagnostic, { position: result.diagnosticPositions?.get(diagnostic) })),
  }
}

/**
 * The {@link Report} of a run that failed before any config generated, such as a config that does not load, so a
 * `json` consumer reads the same shape as for a generated config: empty counts and plugins, and `diagnostic`.
 */
export function buildFailedReport(diagnostic: Diagnostic): Report {
  return {
    name: '',
    status: 'failed',
    plugins: { passed: 0, failed: [], total: 0 },
    counts: Diagnostics.count([diagnostic]),
    filesCreated: 0,
    filesUnchanged: 0,
    filesFromLockfile: 0,
    durationMs: 0,
    output: '',
    timings: [],
    diagnostics: Diagnostics.isProblem(diagnostic) ? [Diagnostics.serialize(diagnostic)] : [],
  }
}
