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
import { createLogger, type Logger } from './features/index.ts'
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

class Summary {
  readonly #logger: Logger
  readonly #recorder = createResultRecorder()
  readonly #tracker: FileChangeTracker
  readonly #logLevel: number
  readonly #audience: 'human' | 'agent'
  // A check writes nothing to the output either.
  readonly #writesNothing: boolean
  readonly #outputCheck: SummaryOptions['outputCheck']
  // An array config often shares one root, so its `node_modules` is read once.
  readonly #versions: Map<string, Promise<Versions | undefined>> = memo.create()

  constructor({ hooks, logLevel, writer = defaultWriter(), dryRun = false, outputCheck, lockfile = true }: SummaryOptions) {
    this.#logger = createLogger({ writer, logLevel })
    this.#logLevel = logLevel
    this.#audience = writer.mode === 'rich' ? 'human' : 'agent'
    this.#writesNothing = dryRun || Boolean(outputCheck)
    this.#outputCheck = outputCheck
    // A check compares the output itself, so the tracker only collects the paths it generated.
    this.#tracker = createFileChangeTracker({ hooks, enabled: logLevel > logLevelMap.silent && !outputCheck, dryRun, lockfile })
  }

  /** Draws one event, and prints the summary of the config that a `kubb:result` ends. */
  async push(event: RunnerEvent): Promise<void> {
    // A Studio command can install a plugin, so the next run reads the versions again.
    if (event.type === 'studio:request:end') this.#versions.clear()
    const result = 'run' in event ? this.#recorder.push(event) : undefined
    await this.#logger.push({ event, summarize: async () => result && this.#print(result) })
  }

  /** Ends what the logger still has open, such as the group of a config that threw or the spinner of a Studio session. */
  close(): Promise<void> {
    return this.#logger.close()
  }

  async #print({ config, ...recorded }: GenerationResult): Promise<void> {
    const outputCheck = this.#outputCheck
    const generation = this.#tracker.take(config)
    // The plain summary prints where a problem sits in the spec and the installed versions. The human summary draws its
    // own code frame through the logger.
    const locates = this.#audience === 'agent'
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
      logLevel: this.#logLevel as PrintSummaryOptions['logLevel'],
      render: this.#logger.renderSummary,
      audience: this.#audience,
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
