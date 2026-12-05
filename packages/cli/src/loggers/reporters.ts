import { resolve } from 'node:path'
import process from 'node:process'
import { memo } from '@internals/utils'
import type { Config, Diagnostic, GenerationResult, Hookable, KubbGenerationEndContext, KubbHooks, Reporter, ReporterContext, Versions } from '@kubb/core'
import { createCliReporter, logLevel as logLevelMap } from '@kubb/core'
import { type ChangeTally, createChangeTally, createFileChangeTracker, getInputPath, type TrackedGeneration } from '@internals/shared'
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
    tally.linesAdded += file.linesAdded
    tally.linesRemoved += file.linesRemoved
    tally.files.push({ path: file.path, status: file.status, linesAdded: file.linesAdded, linesRemoved: file.linesRemoved })
  }
  return tally
}

/** The built-in reporters that show what a run changed: the counts and the changed files. */
const CHANGE_REPORTERS = new Set<string>(['cli', 'json'])

export type ReportersOptions = {
  hooks: Hookable<KubbHooks>
  /** Output verbosity. Use the `logLevel` constants exported from `@kubb/core`. */
  logLevel: number
  reporters: ReadonlyArray<Reporter>
  /** Overrides the terminal-based pick, e.g. the plain writer for `kubb studio snapshot` or the `json` run log on stderr. */
  writer?: LoggerWriter
  /**
   * Labels the memory-backed generation as a preview rather than a completed write.
   */
  dryRun?: boolean
  /**
   * Hands `fileChanges` to every reporter, not only `cli`.
   */
  fileChanges?: boolean
  /**
   * Compares the generated files with the output on disk for `--check`, at every log level and for every reporter.
   */
  outputCheck?: Pick<OutputCheck, 'compare' | 'original'>
  /** Set to `false` to count the changes of a dry run without `kubb-lock.json`. */
  lockfile?: boolean
  /** Shares the spec positions and versions with the other reporters of the run, so each is read once. */
  lookups?: ReportLookups
}

/** Where each problem sits in the spec, and the installed versions, cached for the reporters that print them. */
export type ReportLookups = {
  positions: WeakMap<ReadonlyArray<Diagnostic>, ReturnType<typeof locateDiagnostics>>
  versions: Map<string, Promise<Versions | undefined>>
}

/** An empty {@link ReportLookups}. Pass the same one to every `installReporters` call of a run. */
export function createReportLookups(): ReportLookups {
  return { positions: memo.create({ weak: true }), versions: memo.create() }
}

// The `cli` result shows the counted changes, including files the run left as they were.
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

class Reporters {
  readonly #selected: Array<Reporter>
  readonly #ctx: ReporterContext
  readonly #pluginFiles: Map<string, Array<string>> | undefined
  readonly #seen = new Set<string>()
  readonly #outputCheck: ReportersOptions['outputCheck']
  // An array config often shares one root, so its `node_modules` is read once.
  readonly #lookups: ReportLookups

  constructor({
    hooks,
    logLevel,
    reporters,
    writer = defaultWriter(),
    dryRun = false,
    fileChanges = false,
    outputCheck,
    lockfile = true,
    lookups = createReportLookups(),
  }: ReportersOptions) {
    this.#lookups = lookups
    const hasJson = reporters.some((reporter) => reporter.name === 'json')
    const audience = writer.mode === 'rich' ? 'human' : 'agent'
    this.#selected = reporters.flatMap((reporter) => {
      if (reporter.name !== 'cli') return [reporter]
      // `json` owns stdout.
      if (hasJson) return []
      return [createCliReporter({ render: installLogger({ hooks, writer, logLevel }).renderSummary, audience })]
    })
    this.#ctx = { logLevel }
    this.#outputCheck = outputCheck
    const pluginFiles = this.#selected.some((reporter) => reporter.needsPluginFiles) ? memo.create<string, Array<string>>() : undefined
    this.#pluginFiles = pluginFiles
    if (pluginFiles) {
      hooks.hook('kubb:plugin:end', ({ plugin, files }) => {
        for (const file of files) {
          if (this.#seen.has(file.path)) continue
          this.#seen.add(file.path)
          memo(pluginFiles, plugin.name, () => []).push(file.path)
        }
      })
    }

    const countsChanges = this.#selected.some((reporter) => CHANGE_REPORTERS.has(reporter.name))
    const trackChanges = (fileChanges || countsChanges) && logLevel > logLevelMap.silent
    // A check compares the output itself, so the tracker only collects the paths it generated.
    const tracker = createFileChangeTracker({ hooks, enabled: trackChanges && !outputCheck, dryRun, lockfile })
    hooks.hook('kubb:generation:start', () => {
      this.#pluginFiles?.clear()
      this.#seen.clear()
    })
    // A Studio command can install a plugin, so the next run reads the versions again.
    hooks.hook('studio:command', () => lookups.versions.clear())

    // `json` and the plain summary print where a problem sits in the spec and the installed versions. The human `cli`
    // summary draws its own code frame through the logger.
    const locates = this.#selected.some((reporter) => reporter.name === 'json' || (reporter.name === 'cli' && audience === 'agent'))
    // A check reports on the config the user wrote, not on the copy prepared to write nothing.
    const reportedConfig = (config: Config): Config => outputCheck?.original(config) ?? config
    // A check writes nothing to the output either, and every reporter gets its file changes.
    const writesNothing = dryRun || Boolean(outputCheck)
    const changesForAll = fileChanges || Boolean(outputCheck)

    hooks.hook('kubb:generation:end', async ({ config, storage, diagnostics = [], filesCreated = 0, status = 'success', hrStart = process.hrtime() }) => {
      const current = tracker.take()
      const result: GenerationResult = {
        config: reportedConfig(config),
        diagnostics,
        diagnosticPositions: locates ? await this.#locate({ config, diagnostics }) : undefined,
        // A failed read leaves the versions out rather than failing the report.
        versions: locates ? await this.#readVersions(resolve(config.root ?? '.')) : undefined,
        filesCreated,
        filesUnchanged: current?.filesUnchanged ?? 0,
        dryRun: writesNothing,
        status,
        hrStart,
      }
      const counted = current && status !== 'failed' ? await this.#countChanges({ config, storage, current }) : undefined
      await this.#report({ result, cliResult: withChanges({ result, counted }), changesForAll })
    })

    // A run aborted before `kubb:lifecycle:end` never drained, so its reports must not reach this one.
    hooks.hook('kubb:lifecycle:start', () => {
      for (const reporter of this.#selected) reporter.reset?.()
    })

    hooks.hook('kubb:lifecycle:end', async () => {
      for (const reporter of this.#selected) await reporter.drain?.(this.#ctx)
    })
  }

  async #report({ result, cliResult, changesForAll }: { result: GenerationResult; cliResult: GenerationResult; changesForAll: boolean }): Promise<void> {
    const pluginFiles = this.#pluginFiles
    for (const reporter of this.#selected) {
      const grouped = reporter.needsPluginFiles && pluginFiles?.size ? [...pluginFiles].map(([plugin, files]) => ({ plugin, files: [...files] })) : undefined
      await reporter.report({ ...(CHANGE_REPORTERS.has(reporter.name) || changesForAll ? cliResult : result), pluginFiles: grouped }, this.#ctx)
    }
  }

  #readVersions(root: string): Promise<Versions | undefined> {
    return memo(this.#lookups.versions, root, () => readVersions(root).catch(() => undefined))
  }

  /** Where each problem sits in the config's input, when that input is a local file. */
  async #locate({ config, diagnostics }: { config: Config; diagnostics: ReadonlyArray<Diagnostic> }) {
    const input = getInputPath(config)
    return memo(this.#lookups.positions, diagnostics, () =>
      locateDiagnostics({ adapter: config.adapter, input: input && resolve(config.root, input), root: resolve(config.root), diagnostics }),
    )
  }

  /** The run's totals: the check's comparison, or what the tracker counted. */
  async #countChanges({
    config,
    storage,
    current,
  }: Pick<KubbGenerationEndContext, 'config' | 'storage'> & { current: TrackedGeneration }): Promise<
    (ChangeTally & { check?: GenerationResult['check'] }) | undefined
  > {
    const outputCheck = this.#outputCheck
    if (outputCheck) {
      const { unchanged, fromLockfile, ...check } = await outputCheck.compare({ config, storage, paths: new Set(current.paths) })
      return { ...tallyCheck({ files: check.files, unchanged, fromLockfile }), check }
    }
    return current.count({ config, storage })
  }
}

/**
 * Installs the live logger and wires the selected reporters. `cli` renders its summary through the logger, in the plain
 * layout for any writer but the rich one, and is skipped when `json` owns stdout.
 */
function installReporters(options: ReportersOptions): Reporters {
  return new Reporters(options)
}

export default installReporters

/** Picks the reporters whose `name` is in `names`, in the given order (the CLI maps `--reporter` to this); duplicates and unknown names are skipped. */
export function selectReporters(reporters: ReadonlyArray<Reporter>, names: ReadonlyArray<string>): Array<Reporter> {
  return [...new Set(names)].flatMap((name) => reporters.find((reporter) => reporter.name === name) ?? [])
}
