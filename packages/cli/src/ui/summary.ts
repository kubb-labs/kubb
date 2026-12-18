import { styleText } from 'node:util'
import { formatMs, getElapsedMs } from '@internals/utils'
import { emitRunResult, toEventText } from './commandRun.ts'
import { logOutro } from './intro.ts'

export type SummaryStatus = 'success' | 'failed' | 'warning' | 'planned' | 'canceled'

export type Summary = (title: string, status: SummaryStatus, lines: ReadonlyArray<string>) => void

export function createSummary(hrStart: [number, number]): Summary {
  return (title, status, lines) => logCommandSummary({ title, status, hrStart, block: true, lines })
}

/**
 * Finishes a command with the labeled details, then its outcome and duration, so the outcome is the last thing printed.
 * A command with prompts closes its existing block; validation writes a standalone summary. The outcome is also the
 * `kubb:result` of the run in flight.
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
  emitRunResult({ status, label: title, details: lines.map(toEventText).filter(Boolean), hrStart })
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
