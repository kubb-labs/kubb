import type { SummaryRenderer } from '@kubb/core'
import { createFeatureContext } from './context.ts'
import type { LoggerContextOptions } from './context.ts'
import { createGeneration } from './generation.ts'
import { createPhases } from './phases.ts'
import { createDiagnosticPrinter } from './printer.ts'
import { createProgress } from './progress.ts'
import { createSession } from './session.ts'
import { createSpinner } from './spinner.ts'
import { createWalk } from './walk.ts'

/**
 * Wires a {@link LoggerWriter} onto the run's hooks. Each feature registers the hooks for one
 * concern. The rich writer gets one group per config, a step over the plugin work, a progress bar
 * for the writes, and one step per output phase. Both get the summary, the plain one only that.
 * It hands back `renderSummary`, which writes the summary inside the group opened
 * for that config and closes the group.
 */
export function installLogger(options: LoggerContextOptions): { renderSummary: SummaryRenderer } {
  const ctx = createFeatureContext(options)
  const spinner = createSpinner(ctx)
  const progress = createProgress({ ctx, spinner })
  const walk = createWalk({ ctx, spinner, progress })
  const phases = createPhases({ ctx, spinner })
  const printer = createDiagnosticPrinter({ ctx, spinner, progress, phases })
  createSession({ ctx, spinner })
  const generation = createGeneration({ ctx, spinner, progress, walk, phases, printer })
  return { renderSummary: generation.renderSummary }
}
