import { styleText } from 'node:util'
import type { ValueOf } from '@internals/utils'
import { type GenerationResult, logLevel as logLevelMap } from '../generationResult.ts'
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

/**
 * @deprecated Read `files`, `diagnostics` and `success` from the result of `kubb.generate()`. Removed in Kubb v6.
 */
export type PrintSummaryOptions = {
  /**
   * Output verbosity. Use the `logLevel` constants exported from `@kubb/core`. Prints nothing at `silent`, and adds the
   * per-plugin timings, and every stack frame in plain output, at `verbose`.
   */
  logLevel: ValueOf<typeof logLevelMap>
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
 * Prints the summary of one config's {@link GenerationResult}: the files it changed, its problems, and, at `verbose`,
 * the per-plugin timings.
 *
 * @example
 * ```ts
 * printSummary(result, { logLevel: logLevel.info, render: (lines) => lines.forEach((line) => clack.log.message(line)) })
 * ```
 *
 * @deprecated Read `files`, `diagnostics` and `success` from the result of `kubb.generate()`. Removed in Kubb v6.
 */
export function printSummary(
  result: GenerationResult,
  { logLevel, audience = 'human', render = audience === 'agent' ? plainRenderer : consoleRenderer }: PrintSummaryOptions,
): void {
  if (logLevel <= logLevelMap.silent) {
    return
  }

  const report = buildReport(result)
  const verbose = logLevel >= logLevelMap.verbose
  const lines = audience === 'agent' ? formatPlainSummary(result, { verbose }) : formatSummary(report, { showTimings: verbose })

  render(lines, { title: report.name, status: report.status })
}
