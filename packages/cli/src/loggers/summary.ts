import { resolve } from 'node:path'
import { styleText } from 'node:util'
import { getInputPath, memo, redactUrl } from '@internals/utils'
import { type Config, type Diagnostic, eventName, getEventSource, type Hookable, type KubbHooks } from '@kubb/core'
import type { RunnerEvent } from '@kubb/studio'
import {
  type ChangeTally,
  createFileChangeTracker,
  type FileChangeTracker,
  type GenerationResult,
  logLevel as logLevelMap,
  printSummary,
  type PrintSummaryOptions,
  tallyChanges,
  toGenerationResult,
  type TrackedGeneration,
  type Versions,
} from '@internals/shared'
import { writer as defaultWriter } from '../ui/log.ts'
import { createLoggerContext, type LoggerContext } from './features/context.ts'
import { createPrinter, type Printer } from './features/printer.ts'
import { createSession, type Session } from './features/session.ts'
import { createSpinner, type Spinner } from './features/spinner.ts'
import { createTimelineView, type TimelineView } from './features/timelineView.ts'
import { locateDiagnostics } from './specFrame.ts'
import { readVersions } from './versions.ts'
import type { LoggerWriter } from './types.ts'
import type { OutputCheck } from '../runners/generate/outputCheck.ts'

export type SummaryOptions = {
  /** The hooks of the build, which count the files it writes. */
  hooks: Hookable<KubbHooks>
  /** Output verbosity. Use the {@link logLevelMap} constants. */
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
 * Draws a run's events with a {@link LoggerWriter}. The rich writer gets one group per config and one step per step of
 * the run, worded by the timeline that Kubb Studio shows too. Both get the summary, the plain one only that.
 */
class Summary {
  readonly #ctx: LoggerContext
  readonly #spinner: Spinner
  readonly #timelineView: TimelineView
  readonly #printer: Printer
  readonly #session: Session
  readonly #tracker: FileChangeTracker
  // A check writes nothing to the output either.
  readonly #writesNothing: boolean
  readonly #outputCheck: SummaryOptions['outputCheck']
  // An array config often shares one root, so its `node_modules` is read once.
  readonly #versions: Map<string, Promise<Versions | undefined>> = memo.create()
  // The running config's name, for the plain verdict of a config that ends without a summary.
  #name = ''

  constructor({ hooks, logLevel, writer = defaultWriter(), dryRun = false, outputCheck, lockfile = true }: SummaryOptions) {
    const ctx = createLoggerContext({ writer, logLevel })
    const spinner = createSpinner(ctx)
    this.#ctx = ctx
    this.#spinner = spinner
    this.#timelineView = createTimelineView({ ctx, spinner })
    this.#printer = createPrinter({ ctx, spinner })
    this.#session = createSession({ ctx, spinner })
    this.#writesNothing = dryRun || Boolean(outputCheck)
    this.#outputCheck = outputCheck
    // A check compares the output itself, so the tracker only collects the paths it generated.
    this.#tracker = createFileChangeTracker({ hooks, enabled: logLevel > logLevelMap.silent && !outputCheck, dryRun, lockfile })
  }

  /** Draws one event, and prints the summary of the config that a `kubb:run:done` ends. */
  async push(event: RunnerEvent): Promise<void> {
    if (!('run' in event)) {
      // A Studio request can install a plugin, so the next run reads the versions again.
      if (event.type === eventName.studioRequestDone) this.#versions.clear()
      this.#session.push(event)
      return
    }
    // A run of a Studio session is one line, which the session draws.
    const drawsRun = !this.#ctx.session
    const ends = event.type === eventName.runDone
    if (drawsRun && !ends) this.#timelineView.push(event)
    await this.#printer.push(event)
    this.#session.pushRun(event)
    if (!drawsRun) return

    if (event.type === eventName.runStart) await this.#start(getEventSource(event))
    if (!ends) return
    await this.#end(toGenerationResult(event))
    // A step that never ended closes with the result, under the summary.
    this.#timelineView.push(event)
  }

  /** Whether a config started and its summary did not print yet. */
  get open(): boolean {
    return this.#ctx.groupOpen
  }

  /**
   * Ends what is still open, such as the spinner of a Studio session. A config that threw before its end has no
   * summary, so the problems it held print before its group closes. Plain output leads with the verdict, so there they
   * go under a failed headline.
   */
  async close(): Promise<void> {
    await this.#printer.flush(['✗ kubb generate failed', ...(this.#name ? [`config: ${this.#name}`] : [])])
    this.#printer.flushNotes()
    this.#closeGroup(styleText('red', '✗ Generation failed'))
    this.#spinner.stop()
    this.#printer.reset()
  }

  async #start(config: Config | undefined): Promise<void> {
    const { writer, silent, human, text } = this.#ctx
    await this.close()
    if (!config) return
    this.#name = config.name ?? ''
    this.#printer.setSpec(config)
    if (silent) return

    const input = getInputPath(config)
    if (human) writer.group(text([styleText('bold', config.name ?? 'kubb'), input ? styleText('dim', redactUrl(input)) : undefined].filter(Boolean).join(' ')))
    this.#ctx.groupOpen = true
    this.#printer.state.holding = true
    this.#spinner.start('Parsing spec')
  }

  async #end(result: GenerationResult | undefined): Promise<void> {
    this.#spinner.stop()
    // The plain summary lists the problems itself, so they wait for it. A summary that never renders leaves them to
    // the next flush.
    if (this.#ctx.human) await this.#printer.flush()
    if (result) await this.#print(result)
  }

  #closeGroup(title: string): void {
    const { groupOpen, human, writer } = this.#ctx
    if (!groupOpen) return
    this.#ctx.groupOpen = false
    this.#spinner.stop()
    if (human) writer.groupEnd(title)
  }

  async #print({ config, ...generated }: GenerationResult): Promise<void> {
    const { human, logLevel } = this.#ctx
    const outputCheck = this.#outputCheck
    const generation = this.#tracker.take(config)
    const result: GenerationResult = {
      ...generated,
      // A check reports on the config the user wrote, not on the copy prepared to write nothing.
      config: outputCheck?.original(config) ?? config,
      dryRun: this.#writesNothing,
      ...(await this.#plainDetails({ config, diagnostics: generated.diagnostics })),
    }
    const counted = generation && result.status !== 'failed' ? await this.#countChanges({ config, generation }) : undefined
    // A check builds in memory, so its group says so instead of claiming the generation succeeded before the verdict.
    const passedTitle = config.output.write === false ? '✓ Built in memory' : '✓ Generation succeeded'
    printSummary(withChanges({ result, counted }), {
      logLevel: logLevel as PrintSummaryOptions['logLevel'],
      render: (lines, { status }) =>
        this.#draw({ lines, title: status === 'failed' ? styleText('red', this.#printer.failedTitle()) : styleText('green', passedTitle) }),
      audience: human ? 'human' : 'agent',
    })
  }

  // Closes the config's group on `title` and draws its summary.
  #draw({ lines, title }: { lines: ReadonlyArray<string>; title: string }): void {
    const { groupOpen, human, writer } = this.#ctx
    if (!groupOpen) return
    this.#closeGroup(title)
    writer.diagnostic([...lines])
    if (human) return
    this.#printer.release()
    this.#printer.flushNotes()
  }

  /** What only the plain summary prints. The printer draws the code frame of a problem in the human one. */
  async #plainDetails({
    config,
    diagnostics,
  }: Pick<GenerationResult, 'config' | 'diagnostics'>): Promise<Pick<GenerationResult, 'diagnosticPositions' | 'versions'>> {
    if (this.#ctx.human) return {}
    const root = resolve(config.root ?? '.')

    return {
      diagnosticPositions: await locate({ config, diagnostics }),
      // A failed read leaves the versions out rather than failing the summary.
      versions: await memo(this.#versions, root, () => readVersions(root).catch(() => undefined)),
    }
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
    return { ...tallyChanges({ files: check.files, unchanged, fromLockfile }), check }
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
