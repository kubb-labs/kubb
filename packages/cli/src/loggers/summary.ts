import { resolve } from 'node:path'
import { getInputPath, memo } from '@internals/utils'
import type { Config, Diagnostic, GenerationResult, Hookable, KubbHooks, Versions } from '@kubb/core'
import type { RunnerEvent } from '@kubb/studio'
import { logLevel as logLevelMap, type PrintSummaryOptions, printSummary } from '@kubb/core'
import {
  type ChangeTally,
  createChangeTally,
  createFileChangeTracker,
  createResultRecorder,
  type FileChangeTracker,
  type TrackedGeneration,
} from '@internals/shared'
import { writer as defaultWriter } from '../ui/log.ts'
import { type CommandOutput, createCommandOutput } from './features/commandOutput.ts'
import { createLoggerContext, type LoggerContext } from './features/context.ts'
import { createGeneration, type Generation } from './features/generation.ts'
import { createPrinter, type Printer } from './features/printer.ts'
import { createSession, type Session } from './features/session.ts'
import { createSpinner } from './features/spinner.ts'
import { createTimelineView, type TimelineView } from './features/timelineView.ts'
import { locateDiagnostics } from './specFrame.ts'
import { readVersions } from './versions.ts'
import type { LoggerWriter } from './types.ts'
import type { OutputCheck } from '../runners/generate/outputCheck.ts'

/** The totals of a check, from the files it found out of date. */
function tallyCheck({
  files,
  unchanged,
  fromLockfile,
}: {
  files: NonNullable<GenerationResult['check']>['files']
  unchanged: number
  fromLockfile: number
}): ChangeTally {
  const tally = createChangeTally()
  tally.unchanged = unchanged
  tally.fromLockfile = fromLockfile
  for (const file of files) {
    tally[file.status]++
    tally.additions += file.additions
    tally.deletions += file.deletions
    tally.files.push(file)
  }
  return tally
}

export type SummaryOptions = {
  /** The hooks of the build, which count the files it writes. */
  hooks: Hookable<KubbHooks>
  /** Output verbosity. Use the `logLevel` constants exported from `@kubb/core`. */
  logLevel: number
  /** Overrides the terminal-based pick, such as the plain writer for `kubb studio build`. */
  writer?: LoggerWriter
  /**
   * Labels the memory-backed generation as a preview rather than a completed write.
   */
  dryRun?: boolean
  /**
   * Compares the generated files with the output on disk for `--check`, at every log level.
   */
  outputCheck?: Pick<OutputCheck, 'compare' | 'original'>
  /** Set to `false` to count the changes of a dry run without `kubb-lock.json`. */
  lockfile?: boolean
}

// The summary shows the counted changes, including files the run left as they were.
function withChanges({
  result,
  counted,
}: {
  result: GenerationResult
  counted: (ChangeTally & { check?: GenerationResult['check'] }) | undefined
}): GenerationResult {
  if (!counted) return { ...result }
  const { unchanged, fromLockfile, check, files, ...changes } = counted
  return {
    ...result,
    filesCreated: changes.added + changes.modified + unchanged,
    filesUnchanged: unchanged,
    filesFromLockfile: fromLockfile,
    fileChanges: changes,
    changedFiles: files,
    check,
  }
}

/**
 * Draws a run's events with a {@link LoggerWriter}. Each feature handles one concern. The rich writer gets one group
 * per config and one step per step of the run, worded by the timeline that Kubb Studio shows too. Both get the
 * summary, the plain one only that.
 */
class Summary {
  readonly #ctx: LoggerContext
  readonly #timelineView: TimelineView
  readonly #commandOutput: CommandOutput
  readonly #printer: Printer
  readonly #session: Session
  readonly #generation: Generation
  readonly #recorder = createResultRecorder()
  readonly #tracker: FileChangeTracker
  // A check writes nothing to the output either.
  readonly #writesNothing: boolean
  readonly #outputCheck: SummaryOptions['outputCheck']
  // An array config often shares one root, so its `node_modules` is read once.
  readonly #versions: Map<string, Promise<Versions | undefined>> = memo.create()

  constructor({ hooks, logLevel, writer = defaultWriter(), dryRun = false, outputCheck, lockfile = true }: SummaryOptions) {
    const ctx = createLoggerContext({ writer, logLevel })
    const spinner = createSpinner(ctx)
    this.#ctx = ctx
    this.#timelineView = createTimelineView({ ctx, spinner })
    this.#commandOutput = createCommandOutput(ctx)
    this.#printer = createPrinter({ ctx, spinner })
    this.#session = createSession({ ctx, spinner })
    this.#generation = createGeneration({ ctx, spinner, timelineView: this.#timelineView, commandOutput: this.#commandOutput, printer: this.#printer })
    this.#writesNothing = dryRun || Boolean(outputCheck)
    this.#outputCheck = outputCheck
    // A check compares the output itself, so the tracker only collects the paths it generated.
    this.#tracker = createFileChangeTracker({ hooks, enabled: logLevel > logLevelMap.silent && !outputCheck, dryRun, lockfile })
  }

  /** Draws one event, and prints the summary of the config that a `kubb:result` ends. */
  async push(event: RunnerEvent): Promise<void> {
    if (!('run' in event)) {
      // A Studio command can install a plugin, so the next run reads the versions again.
      if (event.type === 'studio:request:end') this.#versions.clear()
      this.#session.push(event)
      return
    }
    const result = this.#recorder.push(event)
    // A run of a Studio session is one line, which the session draws.
    const drawsRun = !this.#ctx.session
    const ends = event.type === 'kubb:result'
    if (drawsRun && !ends) this.#timelineView.push(event)
    if (drawsRun) this.#commandOutput.push(event)
    await this.#printer.push(event)
    this.#session.pushRun(event)
    if (drawsRun) await this.#generation.push(event)
    if (result) await this.#print(result)
    // A step that never ended closes with the result, under the summary.
    if (drawsRun && ends) this.#timelineView.push(event)
  }

  /** Whether a config started and its summary did not print yet. */
  get open(): boolean {
    return this.#ctx.groupOpen
  }

  /** Ends what is still open, such as the group of a config that threw or the spinner of a Studio session. */
  close(): Promise<void> {
    return this.#generation.close()
  }

  async #print({ config, ...recorded }: GenerationResult): Promise<void> {
    const outputCheck = this.#outputCheck
    const generation = this.#tracker.take(config)
    // The plain summary prints where a problem sits in the spec and the installed versions. The printer draws the code
    // frame of the human one.
    const locates = !this.#ctx.human
    const result: GenerationResult = {
      ...recorded,
      // A check reports on the config the user wrote, not on the copy prepared to write nothing.
      config: outputCheck?.original(config) ?? config,
      diagnosticPositions: locates ? await locate({ config, diagnostics: recorded.diagnostics }) : undefined,
      // A failed read leaves the versions out rather than failing the summary.
      versions: locates ? await this.#readVersions(resolve(config.root ?? '.')) : undefined,
      dryRun: this.#writesNothing,
    }
    const counted = generation && result.status !== 'failed' ? await this.#countChanges({ config, generation }) : undefined
    printSummary(withChanges({ result, counted }), {
      logLevel: this.#ctx.logLevel as PrintSummaryOptions['logLevel'],
      render: this.#generation.renderSummary,
      audience: this.#ctx.human ? 'human' : 'agent',
    })
  }

  #readVersions(root: string): Promise<Versions | undefined> {
    return memo(this.#versions, root, () => readVersions(root).catch(() => undefined))
  }

  /** The run's totals: the check's comparison, or what the tracker counted. */
  async #countChanges({
    config,
    generation,
  }: {
    config: Config
    generation: TrackedGeneration
  }): Promise<(ChangeTally & { check?: GenerationResult['check'] }) | undefined> {
    const outputCheck = this.#outputCheck
    if (!outputCheck) return generation.count()

    const { unchanged, fromLockfile, ...check } = await outputCheck.compare({ config, texts: generation.texts, paths: generation.paths })
    return { ...tallyCheck({ files: check.files, unchanged, fromLockfile }), check }
  }
}

/** Where each problem sits in the config's input, when that input is a local file. */
function locate({ config, diagnostics }: { config: Config; diagnostics: ReadonlyArray<Diagnostic> }) {
  const input = getInputPath(config)

  return locateDiagnostics({ adapter: config.adapter, input: input && resolve(config.root, input), root: resolve(config.root), diagnostics })
}

export type { Summary }

/**
 * Draws the events pushed into it and prints each config's summary when the config finishes: the rich layout for
 * a person at an interactive terminal, and the plain layout for CI, a pipe, or an AI coding agent. Call `close` on
 * the result when the command ends. It counts the changed files through `hooks`, so pass the same ones to `Kubb.generate`.
 */
export function installSummary(options: SummaryOptions): Summary {
  return new Summary(options)
}
