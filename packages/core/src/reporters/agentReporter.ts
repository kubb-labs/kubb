import { isAbsolute, relative } from 'node:path'
import process from 'node:process'
import { formatMs } from '@internals/utils'
import { createReporter, type GenerationResult } from '../createReporter.ts'
import { Diagnostics } from '../diagnostics.ts'
import { host } from '../host.ts'
import { LOCKFILE_NAME } from '../lockfile.ts'
import { buildReport, type Report } from './report.ts'

/**
 * The most changed files the `agent` reporter lists per config. A first run can write thousands, which costs an agent
 * tokens without telling it more than the count does.
 */
export const AGENT_MAX_FILES = 50

function plural(count: number, word: string): string {
  return `${count} ${count === 1 ? word : `${word}s`}`
}

function displayPath(path: string): string {
  const fromCwd = relative(host.cwd(), path)
  return fromCwd.startsWith('..') || isAbsolute(fromCwd) ? path : `./${fromCwd}`
}

/** The first line: what happened, with the counts that matter, so an agent can stop reading after it. */
function headline(report: Report): string {
  const { status, counts, check, dryRun, fileChanges, files, filesCreated, durationMs } = report
  const issues = [counts.errors ? plural(counts.errors, 'error') : undefined, counts.warnings ? plural(counts.warnings, 'warning') : undefined]
  const changed = files?.length ?? (fileChanges ? fileChanges.added + fileChanges.modified + fileChanges.deleted : undefined)
  const lines = fileChanges ? `+${fileChanges.linesAdded} -${fileChanges.linesRemoved}` : undefined
  const time = formatMs(durationMs)

  if (status === 'failed') return ['✗ kubb generate failed', ...issues, time].filter(Boolean).join(' · ')
  if (check) {
    const verdict = check.changed ? `✗ kubb generate --check: ${plural(check.files.length, 'file')} out of date` : '✓ kubb generate --check: up to date'
    return [verdict, ...issues, time].filter(Boolean).join(' · ')
  }
  const verb = dryRun ? '◇ kubb generate --dry-run' : '✓ kubb generate'
  const what =
    changed === undefined ? plural(filesCreated, 'file') : changed ? `${plural(changed, 'file')} ${dryRun ? 'would change' : 'changed'}` : 'no changes'
  return [verb, what, changed ? lines : undefined, ...issues, time].filter(Boolean).join(' · ')
}

/** `modified  src/gen/pet.ts  +8 -5`, one line per changed file, cut at {@link AGENT_MAX_FILES}. */
function fileLines(report: Report): Array<string> {
  const files = report.check?.files ?? report.files ?? []
  if (!files.length) return []
  const shown = files.slice(0, AGENT_MAX_FILES)
  const lines = shown.map((file) => `${file.status.padEnd(8)}  ${file.path}  +${file.linesAdded} -${file.linesRemoved}`)
  if (files.length > shown.length) lines.push(`and ${files.length - shown.length} more`)
  return ['', ...lines]
}

/** The next command to run, when the run left something to do. */
function nextLine(report: Report): string | undefined {
  if (report.status === 'failed') return 'next: fix the errors above, then run `kubb generate` again'
  if (report.check?.changed) return 'next: run `kubb generate` to update them, or `kubb generate --diff` to see the changes'
  if (report.check?.lockfile) return `note: no readable ${LOCKFILE_NAME}, so files the formatter changed show as out of date`
  if (report.dryRun) return 'next: run `kubb generate` to write the files'
  return undefined
}

/**
 * Renders one config's result for an AI coding agent: a headline, the config and output, the changed files, then
 * each problem on labeled `at:`, `why:`, `fix:`, and `docs:` rows, and the next command to run. No color, spinner,
 * or box drawing, so every line is worth its tokens.
 */
export function formatAgentReport(result: GenerationResult): Array<string> {
  const report = buildReport(result)
  const lines = [headline(report)]
  if (report.name) lines.push(`config: ${report.name}`)
  lines.push(`output: ${displayPath(report.output)}`)
  if (report.plugins.failed.length) lines.push(`failed plugins: ${report.plugins.failed.join(', ')}`)
  lines.push(...fileLines(report))

  const problems = result.diagnostics.filter(Diagnostics.isProblem)
  for (const problem of problems) {
    lines.push('', ...Diagnostics.format(problem, { audience: 'agent', position: result.diagnosticPositions?.get(problem) }))
  }

  const next = nextLine(report)
  if (next) lines.push('', next)
  return lines
}

/**
 * The `agent` reporter. Writes each config's result to stdout as plain text for an AI coding agent, with the
 * changed files and every problem's location, cause, fix, and docs link. `kubb generate` uses it when it detects
 * an agent and no `--reporter` is passed.
 */
export const agentReporter = createReporter({
  name: 'agent',
  report(result) {
    process.stdout.write(`${formatAgentReport(result).join('\n')}\n`)
  },
})
