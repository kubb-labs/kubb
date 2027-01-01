/**
 * The terminal output that the `kubb` commands share: the log, the prompts, the run logger, and telemetry.
 * It is its own entry of `@kubb/core`, so only a package with commands loads the prompts.
 *
 * Not a public API. It can change in any release.
 */
export { configArg, logLevelArg } from './args.ts'
export { clock, type LoggerContext } from './run-logger/logger-context.ts'
export type { Spinner } from './run-logger/run-spinner.ts'
export { createPlainWriter } from './writer/plain-writer.ts'
export { locateDiagnostics } from './run-logger/spec-frame.ts'
export { installSummary, type Summary, type SummaryOptions } from './run-logger/run-logger.ts'
export {
  isDebug,
  isDisabled,
  isDisabledByEnv,
  type RunResult,
  type TelemetryPlugin,
  type TelemetryStep,
  toTelemetryPlugins,
  toTelemetryStep,
  trackRun,
} from './telemetry/telemetry.ts'
export { logIntro, logOutro, logSpacer, logTip } from './log/intro.ts'
export { logBlock, logError, logInfo, logStep, logWarn, writer } from './log/log.ts'
export { createSpinner, withSpinner } from './log/spinner.ts'
export { formatTable, logTable } from './log/table.ts'
export { type CapturedLine, canUseTTY, captureOutput, capturedOutput, isAgent, isInteractiveRun, isRichOutput, nameProcess, releaseOutput } from './env.ts'
export { exitCode } from './exit-code.ts'
export { exitCodeOf } from './exit-code-of.ts'
export { resolveKubbDir } from './kubb-dir.ts'
export { readTelemetrySettings, writeTelemetrySettings } from './telemetry/telemetry-settings.ts'
