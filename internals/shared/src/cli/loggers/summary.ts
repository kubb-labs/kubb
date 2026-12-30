import { resolve } from 'node:path'
import { styleText } from 'node:util'
import { getInputPath, memo, redactUrl } from '@internals/utils'
import { type Config, type Diagnostic, eventName, getEventSource, type Hookable, type KubbEvent, type KubbHooks } from '@kubb/core'
import { createFileChangeTracker, type FileChangeTracker, type OutputChanges, type TrackedGeneration } from '../../fileChanges.ts'
import { toGenerationResult } from '../../generationResult.ts'
import { printSummary, type PrintSummaryOptions } from '../../summary/printSummary.ts'
import { type GenerationResult, logLevel as logLevelMap, type Versions } from '../../summary/result.ts'
import { writer as defaultWriter } from '../ui/log.ts'
import { createLoggerContext, type LoggerContext } from './features/context.ts'
import { createPrinter, type Printer } from './features/printer.ts'
import { createSpinner, type Spinner } from './features/spinner.ts'
import { createTimelineView, type TimelineView } from './features/timelineView.ts'
import { locateDiagnostics } from './specFrame.ts'
import { readVersions } from './versions.ts'
import type { LoggerWriter } from './types.ts'

/**
 * What a run changed on disk, with what a check found out about the lockfile.
 */
export type ComparedOutput = OutputChanges & Pick<GenerationResult, 'check'>

/**
 * Compares the generated files with the output on disk, for `kubb generate --check`.
 */
export type OutputComparer = {
  /**
   * What a run of `config` would change.
   */
  compare(output: Pick<TrackedGeneration, 'paths' | 'texts'> & { config: Config }): Promise<ComparedOutput>
  /**
   * The config as the user wrote it.
   */
  original(config: Config): Config
}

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
  outputCheck?: OutputComparer
  /** Set to `false` to compare a dry run without `kubb-lock.json`. */
  lockfile?: boolean
  /**
   * The version of the running Kubb, for the versions a plain summary lists.
   */
  version: string
}

// The summary counts the files the run left as they were too.
function withChanges({ result, compared }: { result: GenerationResult; compared: ComparedOutput | undefined }): GenerationResult {
  if (!compared) return result
  const { files, unchanged, fromLockfile, check } = compared
  return {
    ...result,
    filesCreated: files.filter((file) => file.status !== 'deleted').length + unchanged,
    filesUnchanged: unchanged,
    filesFromLockfile: fromLockfile,
    changedFiles: files,
    check,
  }
}

/**
 * Draws a run's events with a {@link LoggerWriter}. The rich writer gets one group per config and one step per step of
 * the run, worded by the timeline that Kubb Studio shows too. Both get the summary, the plain one only that.
 */
class Summary {
  /**
   * What a caller that prints more than runs, such as `kubb studio`, draws with.
   */
  readonly ctx: LoggerContext
  readonly spinner: Spinner
  readonly #timelineView: TimelineView
  readonly #printer: Printer
  readonly #tracker: FileChangeTracker
  // A check writes nothing to the output either.
  readonly #writesNothing: boolean
  readonly #outputCheck: SummaryOptions['outputCheck']
  readonly #version: string
  // An array config often shares one root, so its `node_modules` is read once.
  readonly #versions: Map<string, Promise<Versions | undefined>> = memo.create()
  // The running config's name, for the plain verdict of a config that ends without a summary.
  #name = ''

  constructor({ hooks, logLevel, writer = defaultWriter(), dryRun = false, outputCheck, lockfile = true, version }: SummaryOptions) {
    const ctx = createLoggerContext({ writer, logLevel })
    const spinner = createSpinner(ctx)
    this.ctx = ctx
    this.spinner = spinner
    this.#timelineView = createTimelineView({ ctx, spinner })
    this.#printer = createPrinter({ ctx, spinner })
    this.#writesNothing = dryRun || Boolean(outputCheck)
    this.#outputCheck = outputCheck
    this.#version = version
    // A check compares the output itself, so the tracker only collects the paths it generated.
    this.#tracker = createFileChangeTracker({ hooks, enabled: logLevel > logLevelMap.silent && !outputCheck, dryRun, lockfile })
  }

  /** Draws one event, and prints the summary of the config that a `kubb:run:done` ends. */
  async push(event: KubbEvent): Promise<void> {
    // A run of a Studio session is one line, which the session draws.
    const drawsRun = !this.ctx.session
    const ends = event.type === eventName.runDone
    if (drawsRun && !ends) this.#timelineView.push(event)
    await this.#printer.push(event)
    if (!drawsRun) return

    if (event.type === eventName.runStart) await this.#start(getEventSource(event))
    if (!ends) return
    await this.#end(toGenerationResult(event))
    // A step that never ended closes with the result, under the summary.
    this.#timelineView.push(event)
  }

  /**
   * Reads the installed versions again for the next run, after something installed a package.
   */
  forgetVersions(): void {
    this.#versions.clear()
  }

  /** Whether a config started and its summary did not print yet. */
  get open(): boolean {
    return this.ctx.groupOpen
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
    this.spinner.stop()
    this.#printer.reset()
  }

  async #start(config: Config | undefined): Promise<void> {
    const { writer, silent, human, text } = this.ctx
    await this.close()
    if (!config) return
    this.#name = config.name ?? ''
    this.#printer.setSpec(config)
    if (silent) return

    const input = getInputPath(config)
    if (human) writer.group(text([styleText('bold', config.name ?? 'kubb'), input ? styleText('dim', redactUrl(input)) : undefined].filter(Boolean).join(' ')))
    this.ctx.groupOpen = true
    this.#printer.state.holding = true
    this.spinner.start('Parsing spec')
  }

  async #end(result: GenerationResult | undefined): Promise<void> {
    this.spinner.stop()
    // The plain summary lists the problems itself, so they wait for it. A summary that never renders leaves them to
    // the next flush.
    if (this.ctx.human) await this.#printer.flush()
    if (result) await this.#print(result)
  }

  #closeGroup(title: string): void {
    const { groupOpen, human, writer } = this.ctx
    if (!groupOpen) return
    this.ctx.groupOpen = false
    this.spinner.stop()
    if (human) writer.groupEnd(title)
  }

  async #print({ config, ...generated }: GenerationResult): Promise<void> {
    const { human, logLevel } = this.ctx
    const outputCheck = this.#outputCheck
    const generation = this.#tracker.take(config)
    const result: GenerationResult = {
      ...generated,
      // A check reports on the config the user wrote, not on the copy prepared to write nothing.
      config: outputCheck?.original(config) ?? config,
      dryRun: this.#writesNothing,
      ...(await this.#plainDetails({ config, diagnostics: generated.diagnostics })),
    }
    const compared = generation && result.status !== 'failed' ? await this.#compareOutput({ config, generation }) : undefined
    // A check builds in memory, so its group says so instead of claiming the generation succeeded before the verdict.
    const passedTitle = config.output.write === false ? '✓ Built in memory' : '✓ Generation succeeded'
    printSummary(withChanges({ result, compared }), {
      logLevel: logLevel as PrintSummaryOptions['logLevel'],
      render: (lines, { status }) =>
        this.#draw({ lines, title: status === 'failed' ? styleText('red', this.#printer.failedTitle()) : styleText('green', passedTitle) }),
      audience: human ? 'human' : 'agent',
    })
  }

  // Closes the config's group on `title` and draws its summary.
  #draw({ lines, title }: { lines: ReadonlyArray<string>; title: string }): void {
    const { groupOpen, human, writer } = this.ctx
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
    if (this.ctx.human) return {}
    const root = resolve(config.root ?? '.')

    return {
      diagnosticPositions: await locate({ config, diagnostics }),
      // A failed read leaves the versions out rather than failing the summary.
      versions: await memo(this.#versions, root, () => readVersions({ root, version: this.#version }).catch(() => undefined)),
    }
  }

  /** What the run changed: from the check, or else from the tracker. */
  async #compareOutput({ config, generation }: { config: Config; generation: TrackedGeneration }): Promise<ComparedOutput | undefined> {
    if (!this.#outputCheck) return generation.changes()

    return this.#outputCheck.compare({ config, texts: generation.texts, paths: generation.paths })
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
