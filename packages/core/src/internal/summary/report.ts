import { isAbsolute, resolve } from 'node:path'
import { relativePath } from '@internals/utils'
import { Diagnostics } from '../../diagnostics/diagnostics.ts'
import type { ChangedFile, GenerationResult, Versions } from '../generation/generation-result.ts'

/**
 * One plugin's elapsed time, derived from a `performance` diagnostic.
 */
export type ReportTiming = {
  plugin: string
  durationMs: number
}

/**
 * The normalized result of generating one config, which the CLI summary renders. Build it with {@link buildReport}.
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
  /**
   * The added, modified, and deleted files, sorted by path, with `path` relative to `config.root`.
   * Left out when the host did not compare the output.
   */
  files?: Array<ChangedFile>
  /**
   * The Kubb version and the installed version of each extension package. Left out when the host did not read them.
   */
  versions?: Versions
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
}

function toReportFiles({ files, root }: { files: ReadonlyArray<ChangedFile>; root: string }): Array<ChangedFile> {
  return files
    .map((file) => ({ ...file, path: isAbsolute(file.path) ? relativePath(root, file.path) : file.path }))
    .toSorted((a, b) => a.path.localeCompare(b.path))
}

/**
 * Builds the normalized {@link Report} for one config from its {@link GenerationResult}. Derives the plugin
 * and issue counts and the per-plugin timings (slowest first) from the diagnostics.
 */
export function buildReport(result: GenerationResult): Report {
  const { config, diagnostics, filesCreated, filesUnchanged = 0, status, duration } = result

  const failed = Diagnostics.failedPlugins(diagnostics)
  const total = config.plugins?.length ?? 0
  const counts = Diagnostics.count(diagnostics)
  const timings = diagnostics
    .filter(Diagnostics.isPerformance)
    .toSorted((a, b) => b.duration - a.duration)
    .map((diagnostic) => ({ plugin: diagnostic.plugin, durationMs: diagnostic.duration }))

  return {
    name: config.name ?? '',
    status,
    // A failed run without timings stopped before any plugin ran, such as on an invalid plugin entry.
    plugins: { passed: status === 'failed' && timings.length === 0 ? 0 : total - failed.length, failed, total },
    counts,
    filesCreated,
    filesUnchanged,
    ...(result.changedFiles ? { files: toReportFiles({ files: result.changedFiles, root: resolve(config.root) }) } : {}),
    ...(result.versions ? { versions: result.versions } : {}),
    durationMs: duration,
    output: resolve(config.root, config.output.path),
    timings,
  }
}
