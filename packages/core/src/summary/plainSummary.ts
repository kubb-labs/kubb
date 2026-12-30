import { formatFileRow as formatRow, formatMs } from '@internals/utils'
import type { FileChange, GenerationResult } from '../generationResult.ts'
import { Diagnostics } from '../diagnostics.ts'
import { buildReport, type Report } from './report.ts'
import { displayPath, lockfileNote, plural } from './summary.ts'

/**
 * The most changed files the plain summary lists per config. A first run can write thousands, which costs an agent
 * tokens without telling it more than the count does.
 */
export const PLAIN_MAX_FILES = 50

/**
 * The most problems the plain summary prints per config, errors first. Kubb Studio sends the same number.
 */
export const PLAIN_MAX_DIAGNOSTICS = 20

function issueParts({ counts }: Report): Array<string> {
  return [counts.errors ? plural(counts.errors, 'error') : undefined, counts.warnings ? plural(counts.warnings, 'warning') : undefined].filter(
    (part): part is string => part !== undefined,
  )
}

function changeParts({ dryRun, fileChanges, files, filesCreated }: Report): Array<string> {
  const changed = files?.length ?? (fileChanges ? fileChanges.added + fileChanges.modified + fileChanges.deleted : undefined)
  if (changed === undefined) return [plural(filesCreated, 'file')]
  if (!changed) return ['no changes']
  const counted = `${plural(changed, 'file')} ${dryRun ? 'would change' : 'changed'}`
  return fileChanges ? [counted, `+${fileChanges.additions} -${fileChanges.deletions}`] : [counted]
}

// The first line holds the verdict and counts, so a reader can stop after it.
function headline(report: Report): string {
  const { status, check, dryRun } = report
  const time = formatMs(report.durationMs)
  if (status === 'failed') return ['✗ kubb generate failed', ...issueParts(report), time].join(' · ')
  if (check) {
    const verdict = check.changed ? `✗ kubb generate --check: ${plural(check.files.length, 'file')} out of date` : '✓ kubb generate --check: up to date'
    return [verdict, ...issueParts(report), time].join(' · ')
  }
  const verb = dryRun ? '◇ kubb generate --dry-run' : '✓ kubb generate'
  return [verb, ...changeParts(report), ...issueParts(report), time].join(' · ')
}

/**
 * One changed file as the plain summary prints it: the status, the path, and the line counts. Kubb Studio prints the
 * same rows.
 *
 * @example
 * `formatFileRow({ path: 'src/gen/pet.ts', status: 'modified', additions: 2, deletions: 1 }) // 'modified  src/gen/pet.ts  +2 -1'`
 *
 * @deprecated Import it from `@kubb/studio/protocol`. Removed from `@kubb/core` in Kubb v6.
 */
export function formatFileRow(file: FileChange): string {
  return formatRow(file)
}

function fileLines(report: Report): Array<string> {
  const files: ReadonlyArray<FileChange> = report.check?.files ?? report.files ?? []
  if (!files.length) return []
  const shown = files.slice(0, PLAIN_MAX_FILES)
  const lines = shown.map(formatRow)
  if (files.length > shown.length) lines.push(`and ${files.length - shown.length} more`)
  return ['', ...lines]
}

// The versions tell the reader when a fix needs an upgrade.
function versionsLine(report: Report): string | undefined {
  if (!report.versions) return undefined
  const packages = Object.entries(report.versions.packages).map(([name, version]) => `${name} ${version}`)
  return `versions: ${[`kubb ${report.versions.kubb}`, ...packages].join(', ')}`
}

function timingsLine({ timings }: Report): string | undefined {
  if (!timings.length) return undefined
  return `timings: ${timings.map(({ plugin, durationMs }) => `${plugin} ${formatMs(durationMs)}`).join(', ')}`
}

function shownProblems(diagnostics: GenerationResult['diagnostics']) {
  const problems = diagnostics.filter(Diagnostics.isProblem)
  const sorted = [...problems.filter((problem) => problem.severity === 'error'), ...problems.filter((problem) => problem.severity !== 'error')]
  return { shown: sorted.slice(0, PLAIN_MAX_DIAGNOSTICS), hidden: Math.max(0, sorted.length - PLAIN_MAX_DIAGNOSTICS) }
}

function nextLine(report: Report): string | undefined {
  if (report.status === 'failed') return 'next: fix the errors above, then run `kubb generate` again'
  if (report.check?.changed) return 'next: run `kubb generate` to update them'
  if (report.dryRun && !report.check) return 'next: run `kubb generate` to write the files'
  return undefined
}

/**
 * Renders one config's result as plain text: a headline, the config, output, and versions, the changed files, then up
 * to {@link PLAIN_MAX_DIAGNOSTICS} problems, errors first, on labeled `at:`, `why:`, `fix:`, and `docs:` rows, and the
 * next command to run. No color, spinner, or box drawing, so the reader gets only the result. The CLI prints
 * it outside an interactive terminal, such as in CI, a pipe, or an AI coding agent. `verbose` adds the plugin times and
 * every stack frame.
 */
export function formatPlainSummary(result: GenerationResult, { verbose = false }: { verbose?: boolean } = {}): Array<string> {
  const report = buildReport(result)
  const lines = [headline(report)]
  if (report.name) lines.push(`config: ${report.name}`)
  lines.push(`output: ${displayPath(report.output)}`)
  const versions = versionsLine(report)
  if (versions) lines.push(versions)
  if (report.plugins.failed.length) lines.push(`failed plugins: ${report.plugins.failed.join(', ')}`)
  const timings = verbose ? timingsLine(report) : undefined
  if (timings) lines.push(timings)
  lines.push(...fileLines(report))

  const { shown, hidden } = shownProblems(result.diagnostics)
  for (const problem of shown) {
    lines.push('', ...Diagnostics.format(problem, { audience: 'agent', position: result.diagnosticPositions?.get(problem), verbose }))
  }
  if (hidden) lines.push('', `and ${plural(hidden, 'more problem')}`)

  const lockfile = report.check?.lockfile
  const closing = [lockfile ? `note: ${lockfileNote(lockfile)}` : undefined, nextLine(report)].filter((line): line is string => line !== undefined)
  if (closing.length) lines.push('', ...closing)

  return lines
}
