import process from 'node:process'
import { formatMs } from '@internals/utils'
import type { ChangedFile, GenerationResult, Reporter } from '../createReporter.ts'
import { Diagnostics } from '../diagnostics.ts'
import { LOCKFILE_NAME } from '../lockfile.ts'
import { buildReport, type Report } from './report.ts'
import { displayPath, plural } from './summary.ts'

/**
 * The most changed files the `agent` reporter lists per config. A first run can write thousands, which costs an agent
 * tokens without telling it more than the count does.
 */
export const AGENT_MAX_FILES = 50

/**
 * The most problems the `agent` reporter prints per config, errors first. Kubb Studio sends the same number.
 */
export const AGENT_MAX_DIAGNOSTICS = 20

/** `1 error · 2 warnings`, or nothing when the run reported no problem. */
function issueParts({ counts }: Report): Array<string> {
  return [counts.errors ? plural(counts.errors, 'error') : undefined, counts.warnings ? plural(counts.warnings, 'warning') : undefined].filter(
    (part): part is string => part !== undefined,
  )
}

/** `3 files changed · +11 -7`, `no changes`, or the file count when the host did not count the changes. */
function changeParts({ dryRun, fileChanges, files, filesCreated }: Report): Array<string> {
  const changed = files?.length ?? (fileChanges ? fileChanges.added + fileChanges.modified + fileChanges.deleted : undefined)
  if (changed === undefined) return [plural(filesCreated, 'file')]
  if (!changed) return ['no changes']
  const counted = `${plural(changed, 'file')} ${dryRun ? 'would change' : 'changed'}`
  return fileChanges ? [counted, `+${fileChanges.linesAdded} -${fileChanges.linesRemoved}`] : [counted]
}

/** The first line: what happened, with the counts that matter, so an agent can stop reading after it. */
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

/** The hunks of a `--diff` patch, without the `=====`, `---`, and `+++` header lines that repeat the file line. */
function patchLines(patch: string): Array<string> {
  const lines = patch.split('\n')
  const start = lines.findIndex((line) => line.startsWith('@@'))
  return start === -1 ? [] : lines.slice(start).map((line) => `  ${line}`)
}

/**
 * `modified  src/gen/pet.ts  +8 -5`, one line per changed file, cut at {@link AGENT_MAX_FILES}. With `--diff`, each
 * file's hunks follow its line.
 */
function fileLines(report: Report): Array<string> {
  const files: ReadonlyArray<ChangedFile & { patch?: string }> = report.check?.files ?? report.files ?? []
  if (!files.length) return []
  const shown = files.slice(0, AGENT_MAX_FILES)
  const lines = shown.flatMap((file) => [
    `${file.status.padEnd(8)}  ${file.path}  +${file.linesAdded} -${file.linesRemoved}`,
    ...(file.patch ? patchLines(file.patch) : []),
  ])
  if (files.length > shown.length) lines.push(`and ${files.length - shown.length} more`)
  return ['', ...lines]
}

/** `versions: kubb 5.31.0, @kubb/plugin-ts 5.31.0`, so an agent can tell when a fix needs an upgrade. */
function versionsLine(report: Report): string | undefined {
  if (!report.versions) return undefined
  const packages = Object.entries(report.versions.packages).map(([name, version]) => `${name} ${version}`)
  return `versions: ${[`kubb ${report.versions.kubb}`, ...packages].join(', ')}`
}

/** The problems to print: errors before warnings, each group in the order Kubb found them, cut at {@link AGENT_MAX_DIAGNOSTICS}. */
function shownProblems(diagnostics: GenerationResult['diagnostics']) {
  const problems = diagnostics.filter(Diagnostics.isProblem)
  const sorted = [...problems.filter((problem) => problem.severity === 'error'), ...problems.filter((problem) => problem.severity !== 'error')]
  return { shown: sorted.slice(0, AGENT_MAX_DIAGNOSTICS), hidden: Math.max(0, sorted.length - AGENT_MAX_DIAGNOSTICS) }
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
 * Renders one config's result for an AI coding agent: a headline, the config, output, and versions, the changed
 * files, then up to {@link AGENT_MAX_DIAGNOSTICS} problems, errors first, on labeled `at:`, `why:`, `fix:`, and `docs:` rows, and the next command to run. No color, spinner,
 * or box drawing, so every line is worth its tokens.
 */
export function formatAgentReport(result: GenerationResult): Array<string> {
  const report = buildReport(result)
  const lines = [headline(report)]
  if (report.name) lines.push(`config: ${report.name}`)
  lines.push(`output: ${displayPath(report.output)}`)
  const versions = versionsLine(report)
  if (versions) lines.push(versions)
  if (report.plugins.failed.length) lines.push(`failed plugins: ${report.plugins.failed.join(', ')}`)
  lines.push(...fileLines(report))

  const { shown, hidden } = shownProblems(result.diagnostics)
  for (const problem of shown) {
    lines.push('', ...Diagnostics.format(problem, { audience: 'agent', position: result.diagnosticPositions?.get(problem) }))
  }
  if (hidden) lines.push('', `and ${plural(hidden, 'more problem')}`)

  const next = nextLine(report)
  if (next) lines.push('', next)
  return lines
}

function createAgentReporter(): Reporter {
  let printed = 0
  return {
    name: 'agent',
    report(result) {
      // A blank line between configs, so each report reads as its own block.
      const separator = printed++ ? '\n' : ''
      process.stdout.write(`${separator}${formatAgentReport(result).join('\n')}\n`)
    },
    reset() {
      printed = 0
    },
  }
}

/**
 * The `agent` reporter. Writes each config's result to stdout as plain text for an AI coding agent, with the
 * changed files, the `--diff` hunks, and every problem's location, cause, fix, and docs link. `kubb generate` uses
 * it when it detects an agent and no `--reporter` is passed.
 */
export const agentReporter = createAgentReporter()
