import { isAbsolute, relative } from 'node:path'
import process from 'node:process'
import { styleText } from 'node:util'
import { formatMs } from '@internals/utils'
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

type Verdict = { text: string; tone: 'red' | 'yellow' | 'green' }

const joinParts = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(separator)

function failedVerdict({ counts, plugins }: Report): Verdict {
  const failed = plugins.failed.length ? `${plugins.failed.join(', ')} failed` : undefined

  return { text: joinParts('✗ Generation failed', counts.errors ? plural(counts.errors, 'error') : undefined, failed), tone: 'red' }
}

function runVerdict(report: Report): Verdict {
  const { counts, filesCreated, filesUnchanged, files } = report
  const tone = counts.warnings ? 'yellow' : 'green'
  if (!files) return { text: `✓ Generated ${plural(filesCreated, 'file')}`, tone }
  const generated = files.length ? `✓ Generated ${plural(files.length, 'file')}` : '✓ Already up to date'

  return { text: joinParts(generated, filesUnchanged ? `${filesUnchanged} unchanged` : undefined), tone }
}

/** One line that says what happened, with the file counts. */
function verdict(report: Report): Verdict {
  return report.status === 'failed' ? failedVerdict(report) : runVerdict(report)
}

/** `1 added · 1 modified · 1 deleted`, only the kinds of change that happened. */
function changeLine({ files = [] }: Report): string | undefined {
  const kinds = (['added', 'modified', 'deleted'] as const).map((status) => ({ status, count: files.filter((file) => file.status === status).length }))
  const parts = kinds.filter(({ count }) => count > 0).map(({ status, count }) => styleText(statusTones[status], `${count} ${status}`))

  return joinParts(...parts) || undefined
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
 * The verdict first, then the kinds of change and the run's details. Verbose output adds plugin timings.
 */
export function formatSummary(report: Report, { showTimings }: { showTimings: boolean }): Array<string> {
  const { text, tone } = verdict(report)
  // A blank line sets the summary apart from the build log above it.
  const lines = ['', styleText(tone, text)]
  for (const line of [changeLine(report), finishedLine(report)]) {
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
