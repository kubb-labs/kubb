import { stripVTControlCharacters, styleText } from 'node:util'
import { captureOutput, logOutro } from '@kubb/core/internal/terminal'
import { formatMs, getElapsedMs } from '@internals/utils'

export type SummaryStatus = 'success' | 'failed' | 'warning' | 'planned' | 'canceled'

export type Summary = (title: string, status: SummaryStatus, lines: ReadonlyArray<string>) => void

export function createSummary(hrStart: [number, number]): Summary {
  return (title, status, lines) => logCommandSummary({ title, status, hrStart, block: true, lines })
}

/** What an outcome is about: the extension, and the version it moved from. */
export type OutcomeSubject = { id?: string | undefined; package?: string | undefined; version?: string | undefined; from?: string | undefined }

/** One closing summary of a command, as data: the whole run, or one extension of it. */
export type Outcome = OutcomeSubject & { status: SummaryStatus; message: string; details: Array<string> }

/** What `add`, `remove`, `update`, and `init` return with `--json`. */
export type CommandResult = {
  /** The worst status among the outcomes. */
  status: SummaryStatus
  dryRun: boolean
  outcomes: Array<Outcome>
  warnings: Array<string>
  errors: Array<string>
}

export type Report = {
  /** A summary that records its outcome, about `subject` when given, and prints nothing. */
  summary: (subject?: OutcomeSubject) => Summary
  result: (options: { dryRun: boolean }) => CommandResult
}

// The worst first: one failed extension makes the run failed. `canceled` is last, so a run that did some work and
// left an extension out is not read as canceled.
const STATUS_ORDER = ['failed', 'warning', 'planned', 'success', 'canceled'] as const satisfies ReadonlyArray<SummaryStatus>

/**
 * Collects the outcomes of a command that prints its result as JSON. It captures the log from here on, so the
 * warnings and errors the command logs land in the result and nothing else reaches stdout.
 */
export function createReport(): Report {
  const log = captureOutput()
  const start = log.length
  const outcomes: Array<Outcome> = []
  const messages = (level: 'warn' | 'error') =>
    log
      .slice(start)
      .filter((line) => line.level === level)
      .map((line) => line.message)

  return {
    summary:
      (subject = {}) =>
      (title, status, lines) => {
        const details = lines.map((line) => stripVTControlCharacters(line).trim()).filter(Boolean)
        outcomes.push({ ...subject, status, message: title, details })
      },
    result: ({ dryRun }) => {
      const errors = messages('error')
      const status = STATUS_ORDER.find((candidate) => outcomes.some((outcome) => outcome.status === candidate)) ?? (errors.length ? 'failed' : 'success')

      return { status, dryRun, outcomes, warnings: messages('warn'), errors }
    },
  }
}

/**
 * Finishes a command with the labeled details, then its outcome and duration, so the outcome is the last thing printed.
 * A command with prompts closes its existing block; validation writes a standalone summary.
 */
export function logCommandSummary({
  title,
  status,
  hrStart,
  lines,
  block = false,
}: {
  title: string
  status: SummaryStatus
  hrStart: [number, number]
  lines: ReadonlyArray<string>
  block?: boolean
}): void {
  const colors = { success: 'green', failed: 'red', warning: 'yellow', planned: 'cyan', canceled: 'dim' } as const
  const symbols = { success: '✓', failed: '✗', warning: '!', planned: '◇', canceled: '○' } as const
  // Details first and the verdict last, the way `oxlint` and `pnpm` end a run.
  const body = lines.length ? [...lines, ''] : []
  const verdict = styleText(colors[status], `${symbols[status]} ${title}`)
  const summary = [...body, verdict, `  ${styleText('dim', `Finished in ${formatMs(getElapsedMs(hrStart))}`)}`].join('\n')
  if (block) {
    logOutro(summary)
    return
  }
  if (status === 'failed') {
    console.error(summary)
    return
  }
  console.log(summary)
}
