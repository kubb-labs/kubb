import { styleText } from 'node:util'
import { createReporter, logLevel as logLevelMap, type Reporter } from '../createReporter.ts'
import type { DiagnosticFormatOptions } from '../formatDiagnostic.ts'
import { formatPlainSummary } from './plainSummary.ts'
import { buildReport } from './report.ts'
import { formatSummary, type SummaryRenderer } from './summary.ts'

/**
 * Renders the summary as plain `console.log` lines so it works in every CLI (no clack/TTY
 * dependency): a blank line, the config name colored by status, then the summary rows.
 */
const consoleRenderer: SummaryRenderer = (lines, { title, status }) => {
  console.log('')
  if (title) {
    console.log(styleText(status === 'failed' ? 'red' : 'green', title))
  }
  for (const line of lines) {
    console.log(line)
  }
}

/** Renders the plain summary as it is: no blank line before it and no colored title, since its first line says it all. */
const plainRenderer: SummaryRenderer = (lines) => {
  console.log(lines.join('\n'))
}

export type CliReporterOptions = {
  /**
   * Sends the summary through output the host already owns, so it lands inside that host's grouping instead of
   * alongside it. Omit it for plain `console.log` lines: a colored title for a person, the bare lines for plain output.
   */
  render?: SummaryRenderer
  /**
   * Who reads the summary. `'agent'` puts the result on the first line, then the changed files, every problem on
   * labeled rows, and the next command to run, for CI, a pipe, or an AI coding agent.
   * @default 'human'
   */
  audience?: DiagnosticFormatOptions['audience']
}

/**
 * Builds a `cli` reporter that renders the {@link Report} for each config as it finishes.
 * Suppressed at `silent`. The `verbose` level adds the per-plugin timings, and every stack frame in plain output.
 *
 * @example
 * ```ts
 * const reporter = createCliReporter({ render: (lines) => lines.forEach((line) => clack.log.message(line)) })
 * ```
 */
export function createCliReporter({ audience = 'human', render = audience === 'agent' ? plainRenderer : consoleRenderer }: CliReporterOptions = {}): Reporter {
  return createReporter({
    name: 'cli',
    report(result, { logLevel }) {
      if (logLevel <= logLevelMap.silent) {
        return
      }

      const report = buildReport(result)
      const verbose = logLevel >= logLevelMap.verbose
      const lines = audience === 'agent' ? formatPlainSummary(result, { verbose }) : formatSummary(report, { showTimings: verbose })

      render(lines, { title: report.name, status: report.status })
    },
  })
}

/**
 * The default `cli` reporter, writing its summary straight to the console. Independent of the live
 * logger view.
 */
export const cliReporter = createCliReporter()
