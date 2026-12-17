import type { SummaryRenderer } from '@kubb/core'
import { createLoggerContext } from './context.ts'
import type { LoggerContextOptions } from './context.ts'
import { createGeneration } from './generation.ts'
import { createPhases } from './phases.ts'
import { createPrinter } from './printer.ts'
import { createProgress } from './progress.ts'
import { createRunLog } from './runLog.ts'
import { createSession } from './session.ts'
import { createSpinner } from './spinner.ts'
import { createWalk } from './walk.ts'

/**
 * Wires a {@link LoggerWriter} onto the run's hooks. Each feature registers the hooks for one
 * concern. The rich writer gets one group per config and one step per step of the run, worded by the
 * run log that Kubb Studio shows too. Both get the summary, the plain one only that.
 * It hands back `renderSummary`, which writes the summary inside the group opened
 * for that config and closes the group.
 */
export function installLogger(options: LoggerContextOptions): { renderSummary: SummaryRenderer } {
  const ctx = createLoggerContext(options)
  // First, so its listeners run before the features that read a step from it.
  const runLog = createRunLog(ctx)
  const spinner = createSpinner(ctx)
  const progress = createProgress({ ctx, spinner, runLog })
  const walk = createWalk({ ctx, spinner, runLog })
  const phases = createPhases({ ctx, spinner, runLog })
  const printer = createPrinter({ ctx, spinner, progress })
  createSession({ ctx, spinner })
  const generation = createGeneration({ ctx, spinner, progress, walk, phases, printer, runLog })
  return { renderSummary: generation.renderSummary }
}
