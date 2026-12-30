import { resolve } from 'node:path'
import process from 'node:process'
import { getInputPath, memo } from '@internals/utils'
import type { Config, Diagnostic, GenerationResult, Hookable, KubbGenerationEndContext, KubbHooks, Versions } from '@kubb/core'
import { logLevel as logLevelMap, type PrintSummaryOptions, printSummary } from '@kubb/core'
import { type ChangeTally, createChangeTally, createFileChangeTracker, type TrackedGeneration } from '@internals/shared'
import { writer as defaultWriter } from '../ui/log.ts'
import { installLogger } from './features/index.ts'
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
  /** Ends what the logger still has open, such as the group of a config that threw or the spinner of a Studio session. */
  readonly close: () => Promise<void>
  readonly #logLevel: number
  readonly #outputCheck: SummaryOptions['outputCheck']
  // An array config often shares one root, so its `node_modules` is read once.
  readonly #positions: WeakMap<ReadonlyArray<Diagnostic>, ReturnType<typeof locateDiagnostics>> = memo.create({ weak: true })
  readonly #versions: Map<string, Promise<Versions | undefined>> = memo.create()

  constructor({ hooks, logLevel, writer = defaultWriter(), dryRun = false, outputCheck, lockfile = true }: SummaryOptions) {
    this.#logLevel = logLevel
    this.#outputCheck = outputCheck
    const audience = writer.mode === 'rich' ? 'human' : 'agent'
    const { renderSummary, close } = installLogger({ hooks, writer, logLevel })
    this.close = close
    const trackChanges = logLevel > logLevelMap.silent
    // A check compares the output itself, so the tracker only collects the paths it generated.
    const tracker = createFileChangeTracker({ hooks, enabled: trackChanges && !outputCheck, dryRun, lockfile })
    // A Studio command can install a plugin, so the next run reads the versions again.
    hooks.hook('studio:command', () => this.#versions.clear())

    // The plain summary prints where a problem sits in the spec and the installed versions. The human summary draws its
    // own code frame through the logger.
    const locates = audience === 'agent'
    // A check reports on the config the user wrote, not on the copy prepared to write nothing.
    const reportedConfig = (config: Config): Config => outputCheck?.original(config) ?? config
    // A check writes nothing to the output either.
    const writesNothing = dryRun || Boolean(outputCheck)

    hooks.hook('kubb:generation:end', async ({ config, files, diagnostics = [], filesCreated = 0, status = 'success', hrStart = process.hrtime() }) => {
      const current = tracker.take()
      const result: GenerationResult = {
        config: reportedConfig(config),
        diagnostics,
        diagnosticPositions: locates ? await this.#locate({ config, diagnostics }) : undefined,
        // A failed read leaves the versions out rather than failing the summary.
        versions: locates ? await this.#readVersions(resolve(config.root ?? '.')) : undefined,
        filesCreated,
        filesUnchanged: current?.filesUnchanged ?? 0,
        dryRun: writesNothing,
        status,
        hrStart,
      }
      const counted = current && status !== 'failed' ? await this.#countChanges({ config, files, current }) : undefined
      printSummary(withChanges({ result, counted }), { logLevel: this.#logLevel as PrintSummaryOptions['logLevel'], render: renderSummary, audience })
    })
  }

  #readVersions(root: string): Promise<Versions | undefined> {
    return memo(this.#versions, root, () => readVersions(root).catch(() => undefined))
  }

  /** Where each problem sits in the config's input, when that input is a local file. */
  async #locate({ config, diagnostics }: { config: Config; diagnostics: ReadonlyArray<Diagnostic> }) {
    const input = getInputPath(config)
    return memo(this.#positions, diagnostics, () =>
      locateDiagnostics({ adapter: config.adapter, input: input && resolve(config.root, input), root: resolve(config.root), diagnostics }),
    )
  }

  /** The run's totals: the check's comparison, or what the tracker counted. */
  async #countChanges({
    config,
    files,
    current,
  }: Pick<KubbGenerationEndContext, 'config' | 'files'> & { current: TrackedGeneration }): Promise<
    (ChangeTally & { check?: GenerationResult['check'] }) | undefined
  > {
    const outputCheck = this.#outputCheck
    if (outputCheck) {
      const { unchanged, fromLockfile, ...check } = await outputCheck.compare({ config, files, paths: new Set(current.paths) })
      return { ...tallyCheck({ files: check.files, unchanged, fromLockfile }), check }
    }
    return current.count({ config, files })
  }
}

/**
 * Installs the live logger and prints each config's summary through it when the config finishes: the rich layout for
 * a person at an interactive terminal, and the plain layout for CI, a pipe, or an AI coding agent. Call `close` on
 * the result when the command ends.
 */
export function installSummary(options: SummaryOptions): { close: () => Promise<void> } {
  return new Summary(options)
}
