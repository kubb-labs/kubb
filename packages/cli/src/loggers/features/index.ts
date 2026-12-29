import type { SummaryRenderer } from '@kubb/core'
import { createLoggerContext } from './context.ts'
import type { LoggerContextOptions } from './context.ts'
import { createGeneration } from './generation.ts'
import { createLooseMessages } from './looseMessages.ts'
import { createPrinter } from './printer.ts'
import { createTimelineView } from './timelineView.ts'
import { createSession } from './session.ts'
import { createSpinner } from './spinner.ts'

/**
 * Wires a {@link LoggerWriter} onto the run's hooks. Each feature registers the hooks for one
 * concern. The rich writer gets one group per config and one step per step of the run, worded by the
 * timeline that Kubb Studio shows too. Both get the summary, the plain one only that.
 * It hands back `renderSummary`, which writes the summary inside the group opened
 * for that config and closes the group, and `close`, which ends what a run that threw left open.
 */
export function installLogger(options: LoggerContextOptions): { renderSummary: SummaryRenderer; close: () => Promise<void> } {
  const ctx = createLoggerContext(options)
  const spinner = createSpinner(ctx)
  // Before the features that ask it whether a step is open, so it reads each event first.
  const timelineView = createTimelineView({ ctx, spinner })
  const looseMessages = createLooseMessages({ ctx, spinner, timelineView })
  const printer = createPrinter({ ctx, spinner })
  createSession({ ctx, spinner })
  const generation = createGeneration({ ctx, spinner, timelineView, looseMessages, printer })
  return { renderSummary: generation.renderSummary, close: () => generation.close() }
}
