import { formatMs, pluralize } from '@internals/utils'
import { Diagnostics } from '../../diagnostics/diagnostics.ts'
import type { GenerationResult } from '../generation/generation-result.ts'
import { buildReport, type Report } from './report.ts'
import { displayPath } from './format-summary.ts'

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
  return [counts.errors ? pluralize(counts.errors, 'error') : undefined, counts.warnings ? pluralize(counts.warnings, 'warning') : undefined].filter(
    (part): part is string => part !== undefined,
  )
}

function changeText({ files, filesCreated }: Report): string {
  if (!files) return `${pluralize(filesCreated, 'file')} built in memory`

  return files.length ? `${pluralize(files.length, 'file')} changed` : 'no changes'
}

// The first line holds the verdict and counts, so a reader can stop after it.
function headline(report: Report): string {
  const time = formatMs(report.durationMs)
  if (report.status === 'failed') return ['✗ kubb generate failed', ...issueParts(report), time].join(' · ')

  return ['✓ kubb generate', changeText(report), ...issueParts(report), time].join(' · ')
}

function fileLines({ files = [] }: Report): Array<string> {
  if (!files.length) return []
  const shown = files.slice(0, PLAIN_MAX_FILES)
  const lines = shown.map(({ status, path }) => `${status.padEnd(8)}  ${path}`)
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
  if (hidden) lines.push('', `and ${pluralize(hidden, 'more problem')}`)

  if (report.status === 'failed') lines.push('', 'next: fix the errors above, then run `kubb generate` again')

  return lines
}
