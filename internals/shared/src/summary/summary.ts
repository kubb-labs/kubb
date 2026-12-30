import { isAbsolute, relative } from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { formatMs } from '@internals/utils'
import { LOCKFILE_NAME } from '@kubb/core'
import type { ChangedFile, FileChange } from './result.ts'
import type { Report } from './report.ts'

/**
 * Writes the summary through the host's output, or plain console lines by default.
 */
export type SummaryRenderer = (lines: ReadonlyArray<string>, meta: { title: string; status: 'success' | 'failed' }) => void

const separator = styleText('dim', ' · ')
const statusTones = { added: 'green', modified: 'yellow', deleted: 'red' } as const

/**
 * The count with its noun, adding `s` for any count other than one.
 *
 * @example
 * `plural(3, 'file') // '3 files'`
 */
export function plural(count: number, word: string): string {
  return `${count} ${count === 1 ? word : `${word}s`}`
}

/** The lines of all `files` together, or `undefined` for a run that did not count them. */
export function countLines(files: ReadonlyArray<ChangedFile | FileChange>): Pick<FileChange, 'additions' | 'deletions'> | undefined {
  const counted = files.filter((file) => 'additions' in file)
  if (!counted.length) return undefined

  return {
    additions: counted.reduce((sum, file) => sum + file.additions, 0),
    deletions: counted.reduce((sum, file) => sum + file.deletions, 0),
  }
}

function lineCounts({ additions, deletions }: Pick<FileChange, 'additions' | 'deletions'>): string {
  return `${styleText(additions ? 'green' : 'dim', `+${additions}`)} ${styleText(deletions ? 'red' : 'dim', `−${deletions}`)}`
}

/**
 * One row per out-of-date file: its status, path, and line counts.
 */
function fileRows({ check, files }: Report): Array<string> {
  if (!check || !files?.length) return []
  // A loop, not `Math.max(...)`: a first check can list thousands of files, and a spread that long can overflow the stack.
  const pathWidth = files.reduce((width, file) => Math.max(width, file.path.length), 0)
  const rows = files.map((file) => {
    const counts = 'additions' in file ? lineCounts(file) : ''

    return `  ${styleText(statusTones[file.status], file.status.padEnd(8))}  ${file.path.padEnd(pathWidth)}  ${counts}`
  })

  return [...rows, '']
}

/** Why a check shows a file the output passes changed as out of date, and how to fix it. */
export function lockfileNote(lockfile: NonNullable<NonNullable<Report['check']>['lockfile']>): string {
  return lockfile === 'missing'
    ? `No readable ${LOCKFILE_NAME}, so a file that \`output.format\`, \`output.lint\`, or \`output.postGenerate\` changed shows as out of date. Run \`kubb generate\` and commit ${LOCKFILE_NAME}.`
    : `--no-lockfile is set, so a file that \`output.format\`, \`output.lint\`, or \`output.postGenerate\` changed shows as out of date. Remove it to compare through ${LOCKFILE_NAME}.`
}

/** A warning the reader needs before the verdict, such as why formatted files show as out of date. */
function warningLines({ check }: Report): Array<string> {
  return check?.lockfile ? [styleText('yellow', `⚠ ${lockfileNote(check.lockfile)}`), ''] : []
}

/** `70 unchanged (3 via kubb-lock.json)`, the way a package manager counts the packages it reused. */
function unchangedText({ filesUnchanged, filesFromLockfile }: Report, word: string): string | undefined {
  if (!filesUnchanged) return undefined
  const via = filesFromLockfile ? ` (${filesFromLockfile} via ${LOCKFILE_NAME})` : ''

  return `${filesUnchanged} ${word}${via}`
}

type Verdict = { text: string; tone: 'red' | 'yellow' | 'green' | 'cyan' }

const joinParts = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(separator)

function failedVerdict({ counts, plugins }: Report): Verdict {
  const failed = plugins.failed.length ? `${plugins.failed.join(', ')} failed` : undefined

  return { text: joinParts('✗ Generation failed', counts.errors ? plural(counts.errors, 'error') : undefined, failed), tone: 'red' }
}

function checkVerdict(report: Report): Verdict {
  if (report.files?.length) return { text: joinParts(`✗ ${plural(report.files.length, 'file')} out of date`, unchangedText(report, 'up to date')), tone: 'red' }
  const via = report.filesFromLockfile ? `${report.filesFromLockfile} via ${LOCKFILE_NAME}` : undefined

  return { text: joinParts(`✓ ${plural(report.filesCreated, 'file')} up to date`, via), tone: report.counts.warnings ? 'yellow' : 'green' }
}

function runVerdict(report: Report): Verdict {
  const { dryRun, counts, filesCreated, files } = report
  const tone = counts.warnings ? 'yellow' : 'green'
  const changed = files?.length ?? 0
  const unchanged = unchangedText(report, 'unchanged')
  if (dryRun)
    return { text: joinParts(changed ? `◇ Dry run: ${plural(changed, 'file')} would change` : '◇ Dry run: no files would change', unchanged), tone: 'cyan' }
  if (!files) return { text: `✓ Generated ${plural(filesCreated, 'file')}`, tone }

  return { text: joinParts(changed ? `✓ Generated ${plural(changed, 'file')}` : '✓ Already up to date', unchanged), tone }
}

/** The verdict: one line that says what happened, with the file counts. It is the line a reader looks for, so it comes last. */
function verdict(report: Report): Verdict {
  if (report.status === 'failed') return failedVerdict(report)
  if (report.check) return checkVerdict(report)

  return runVerdict(report)
}

/** `1 added · 1 modified · 1 deleted`, only the kinds of change that happened. A run that writes nothing adds its lines, `+2 −2`. */
function changeLine({ files = [] }: Report): string | undefined {
  const kinds = (['added', 'modified', 'deleted'] as const).map((status) => ({ status, count: files.filter((file) => file.status === status).length }))
  const parts = kinds.filter(({ count }) => count > 0).map(({ status, count }) => styleText(statusTones[status], `${count} ${status}`))
  const lines = countLines(files)

  return joinParts(...parts, lines && lineCounts(lines)) || undefined
}

/** What to run next, when the run left something to do. */
function fixLine({ check, dryRun, files, status }: Report): string | undefined {
  if (status === 'failed') return undefined
  if (check && files?.length) return 'Run `kubb generate` to update them.'
  if (dryRun && !check) return 'Nothing was written. Run `kubb generate` to write the files.'

  return undefined
}

/** How the plugins did: `2 plugins` when all passed, otherwise how many failed or did not run. */
function pluginText({ plugins }: Report): string {
  const { total, passed, failed } = plugins
  if (!total) return 'no plugins configured'
  if (failed.length) return `${failed.length} of ${plural(total, 'plugin')} failed`
  if (passed < total) return `${total - passed} of ${plural(total, 'plugin')} not run`

  return plural(total, 'plugin')
}

/**
 * A path as the reports show it: relative with `./` inside the working directory, else the absolute path.
 *
 * @example
 * `displayPath('/app/src/gen') // './src/gen', run from /app`
 */
export function displayPath(path: string): string {
  const fromCwd = relative(process.cwd(), path)
  return fromCwd.startsWith('..') || isAbsolute(fromCwd) ? path : `./${fromCwd}`
}

/** `Finished in 218ms · ./src/gen · 2 plugins · 1 warning`, the run's details after the verdict. */
function finishedLine(report: Report): string {
  const { durationMs, output, counts, status } = report
  const parts = [
    `Finished in ${formatMs(durationMs)}`,
    displayPath(output),
    pluginText(report),
    // A failed run names its errors in the verdict.
    counts.errors && status !== 'failed' ? plural(counts.errors, 'error') : undefined,
    counts.warnings ? plural(counts.warnings, 'warning') : undefined,
  ]

  return styleText('dim', parts.filter(Boolean).join(' · '))
}

/**
 * Details first and the verdict last, the way `oxlint`, `oxfmt --check`, and `pnpm` end a run: the
 * out-of-date files with their diffs, then warnings, then one verdict line, the kinds of change,
 * what to run next, and the run's details. Verbose output adds plugin timings.
 */
export function formatSummary(report: Report, { showTimings }: { showTimings: boolean }): Array<string> {
  const { text, tone } = verdict(report)
  // A blank line sets the summary apart from the build log above it.
  const lines = ['', ...fileRows(report), ...warningLines(report), styleText(tone, text)]
  for (const line of [changeLine(report), fixLine(report), finishedLine(report)]) {
    if (line) lines.push(`  ${line}`)
  }

  const { timings } = report
  if (showTimings && timings.length > 0) {
    const nameWidth = Math.max(...timings.map((timing) => timing.plugin.length))
    lines.push('', styleText('dim', 'Plugin timings'))
    for (const timing of timings) lines.push(`  ${timing.plugin.padEnd(nameWidth)}  ${styleText('dim', formatMs(timing.durationMs))}`)
  }

  return lines
}
