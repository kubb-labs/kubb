import path from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { stripVTControlCharacters, styleText } from 'node:util'
import { formatters, linters, loadConfigs, logLevel as logLevelMap } from '@kubb/core/internal'
import {
  createSpinner,
  exitCode,
  installSummary,
  isRichOutput,
  logError,
  logInfo,
  logIntro,
  logOutro,
  logSpacer,
  logStep,
  logTip,
  logWarn,
  nameProcess,
  type Summary,
  type TelemetryPlugin,
  type TelemetryStep,
  toTelemetryPlugins,
  toTelemetryStep,
  trackRun,
  writer,
} from '@kubb/core/internal/terminal'
import { formatMs, getElapsedMs, isKeyOf, loadModule, pluralize, settled } from '@internals/utils'
import { createKubb, createRun, type Diagnostic, type Config, Diagnostics, eventName, getInputKind, type SerializedDiagnostic } from '@kubb/core'
import { version } from '../../../package.json'
import { getBanner } from '../../ui/banner.ts'
import { isOutdated } from '../../version-check/is-outdated.ts'
import { getLatestVersion } from '../../version-check/latest-version.ts'
import { startWatcher } from './watcher.ts'
import { withSmallYoungHeap } from './young-heap.ts'

/** The formatter names from `Config['output'].format`, without `'auto'` (detection, not a tool) and `false` (skip). */
type FormatterName = Exclude<NonNullable<Config['output']['format']>, 'auto' | false>
type LinterName = Exclude<NonNullable<Config['output']['lint']>, 'auto' | false>

// A tool added to the union without a descriptor fails to compile.
formatters satisfies Record<FormatterName, unknown>
linters satisfies Record<LinterName, unknown>

export type GenerateOptions = {
  configs: Array<Config>
  /**
   * Draws the run. It gets each event, one at a time.
   */
  summary: Pick<Summary, 'push' | 'close' | 'watch'>
  /**
   * Sends the telemetry event for this run. Watch mode sets it on the first build only, so a session sends one.
   * @default true
   */
  track?: boolean | undefined
}

// Shows what happened outside a build, such as a config that did not load. A config that threw is still open and holds
// it back, so closing prints it.
async function reportOutsideBuild({ summary, value }: Pick<GenerateOptions, 'summary'> & { value: unknown }): Promise<void> {
  const outside = createRun()
  Diagnostics.emit(outside, value)
  outside.close()
  for await (const event of outside.events) await summary.push(event)
  await summary.close()
}

/** How a run of every config ended: whether each build succeeded, and the files and diagnostics of all of them. */
export type GenerateOutcome = {
  succeeded: boolean
  filesCreated: number
  diagnostics: Array<Diagnostic>
  /** What a run warned of without a diagnostic, such as a formatter that is not installed. */
  warnings: Array<string>
}

/**
 * What `kubb generate --json` prints.
 */
export type GenerationResult = {
  status: 'success' | 'failed'
  /** How many files the configs generated. A dry run counts them without writing them. */
  files: number
  dryRun: boolean
  diagnostics: Array<SerializedDiagnostic>
  /** What the run warned of without a diagnostic, such as a formatter that is not installed. */
  warnings: Array<string>
}

/** A summary that draws nothing, for a run whose caller prints the result itself. */
const silentSummary: Pick<Summary, 'push' | 'close' | 'watch' | 'open'> = { push: async () => {}, close: async () => {}, watch: () => {}, open: false }

/**
 * Generates the configs and returns whether every build succeeded, with their files and diagnostics. Sends one telemetry
 * event for the whole run, with the plugins, files and diagnostics of every config. Its status is `failed` when any config failed.
 */
export async function generate({ configs, summary, track = true }: GenerateOptions): Promise<GenerateOutcome> {
  const hrStart = process.hrtime()
  const diagnostics: Array<Diagnostic> = []
  const plugins: Array<TelemetryPlugin> = []
  const steps: Array<TelemetryStep> = []
  const warnings: Array<string> = []
  const nodeCounts = { operations: 0, schemas: 0 }
  let filesCreated = 0
  let succeeded = true
  const generation = createRun()
  summary.watch(generation)
  const draw = async () => {
    try {
      for await (const event of generation.events) {
        const step = toTelemetryStep(event)
        if (step) steps.push(step)
        if (event.type === eventName.message && event.data.level === 'warn') warnings.push(stripVTControlCharacters(event.data.message))
        await summary.push(event)
      }
    } catch (error) {
      // A terminal that cannot draw stops the build with its error.
      generation.cancel(error)
    }
  }
  const drawn = draw()
  const build = async () => {
    for await (const result of createKubb(configs, { run: generation }).generate()) {
      if (result.error) Diagnostics.emit(generation, result.error)
      diagnostics.push(...result.diagnostics)
      plugins.push(...toTelemetryPlugins(result.kubb.config.plugins))
      nodeCounts.operations += result.input?.operations.length ?? 0
      nodeCounts.schemas += result.input?.schemas.length ?? 0
      filesCreated += result.files.length
      succeeded &&= result.success
    }
  }
  try {
    // Around one generation and not the whole command, so watch mode runs no checks while it waits for a change.
    await withSmallYoungHeap(build).finally(() => {
      generation.close()
      return drawn
    })
    generation.signal.throwIfAborted()
  } catch (error) {
    succeeded = false
    diagnostics.push(Diagnostics.from(error))
    throw error
  } finally {
    // Not awaited: a detached process sends the request, so it never delays the exit.
    if (track && configs.length) {
      void trackRun({ command: 'generate', hrStart, version })({
        plugins,
        filesCreated,
        nodeCounts,
        steps,
        diagnostics,
        status: succeeded ? 'success' : 'failed',
      })
    }
  }
  return { succeeded, filesCreated, diagnostics, warnings }
}

export type GenerateCommandOptions = {
  input?: string | undefined
  configPath?: string | undefined
  logLevel: string
  watch: boolean
  /**
   * Builds as with `output.write: false`, so nothing is written.
   * @default false
   */
  dryRun?: boolean | undefined
  /**
   * Prints nothing, for a caller that prints the returned result itself, as `--json` does.
   * @default false
   */
  json?: boolean | undefined
}

/** Upper bound in milliseconds for the update check's cache read or write once generation is done. */
const UPDATE_WAIT_MS = 1_000

/** `promise`'s value, or `undefined` when it takes longer than `ms`. */
async function withTimeout<T>({ promise, ms }: { promise: Promise<T>; ms: number }): Promise<T | undefined> {
  const timer = new AbortController()
  try {
    return await Promise.race([promise, settled(delay(ms, undefined, { signal: timer.signal }))])
  } finally {
    timer.abort()
  }
}

/** Prints the update notice when npm has a newer version. */
async function printUpdateNotice(latestVersion: Promise<string | undefined>): Promise<void> {
  const latest = await withTimeout({ promise: latestVersion, ms: UPDATE_WAIT_MS })
  if (!latest || !isOutdated({ installed: version, latest })) return

  writer().update([`\`v${version}\` → \`v${latest}\``, 'Update the `kubb` package, then run `kubb update`'], 'Update available for `Kubb`')
}

/**
 * Generates the configs, then again whenever a local `input` file changes. Resolves only once
 * watching ends, on Ctrl+C (`SIGINT`) or `SIGTERM`, so the caller ends the lifecycle once. A signal sets the exit code to 130 or 143. Returns whether the build succeeded
 * when there is no file to watch.
 */
async function watch({ configs, summary, quiet, plain, silent }: GenerateOptions & { quiet: boolean; plain: boolean; silent: boolean }): Promise<boolean> {
  // Plain output also says whether the run watches.
  const announces = !quiet || (plain && !silent)
  const watchPaths = [...new Set(configs.flatMap(({ input }) => (typeof input === 'string' && getInputKind(input) === 'file' ? [input] : [])))]
  if (!watchPaths.length) {
    if (announces) logWarn('Watch mode only follows a local `input` file, so the configs are generated once.')
    return (await generate({ configs, summary })).succeeded
  }
  nameProcess()

  const watched = watchPaths.map((watchPath) => path.relative(process.cwd(), watchPath)).join(', ')
  const label = styleText('yellow', `Watching ${watched}`)
  let first = true
  // Don't removeAll() between builds, that would drop the logger and lifecycle listeners.
  let tracked = false
  const build = async () => {
    const hrStart = process.hrtime()
    // Every config builds again, since an edited spec can change what the configs share.
    const { succeeded } = await generate({ configs, summary, track: !tracked })
    tracked = true
    if (!first && !quiet) logStep(`Rebuilt in ${formatMs(getElapsedMs(hrStart))}`)

    // Plain output leaves out the step line and the tip, and names the watched files once.
    if (!quiet) logStep(label)
    else if (first && announces) console.log(`watching: ${watched}`)
    first = false
    if (succeeded && !quiet) {
      logSpacer()
      logTip()
    }
  }
  // A trigger that lands while a build is queued joins it. One that lands during the build queues one more. Never rejects.
  let queue = Promise.resolve()
  let pending = false
  const buildAfter = async (previous: Promise<void>): Promise<void> => {
    await previous
    pending = false
    try {
      await build()
    } catch (error) {
      await reportOutsideBuild({ summary, value: error })
    }
  }
  const rebuild = (): Promise<void> => {
    if (pending) return queue
    pending = true
    queue = buildAfter(queue)
    return queue
  }
  const { promise: ended, resolve: end } = Promise.withResolvers<number>()
  const onInterrupt = () => end(exitCode.sigint)
  const onTerminate = () => end(exitCode.sigterm)
  process.once('SIGINT', onInterrupt)
  process.once('SIGTERM', onTerminate)

  try {
    // The watcher ignores its startup state, so run the first build here. A failing one keeps watching so the user can fix the input.
    await rebuild()
    const stopWatching = await startWatcher(watchPaths, rebuild, { info: logInfo, error: logError })
    const code = await ended
    await stopWatching()
    // A build that is still running finishes, so its summary still prints.
    await queue
    if (code) process.exitCode = code
    return true
  } finally {
    process.off('SIGINT', onInterrupt)
    process.off('SIGTERM', onTerminate)
  }
}

/**
 * Loads the configs after printing the banner. A failure is shown through `summary`, and the result is its diagnostic.
 */
async function loadGenerationConfigs({
  configPath,
  input,
  watchMode,
  logLevelKey,
  summary,
  quiet,
  plain,
  silent,
}: Pick<GenerateOptions, 'summary'> & {
  configPath?: string | undefined
  input?: string | undefined
  watchMode: boolean
  logLevelKey: string
  quiet: boolean
  plain: boolean
  silent: boolean
}): Promise<Array<Config> | Diagnostic> {
  if (!quiet) {
    console.log(getBanner(version, 'generate'))
    logIntro({ title: 'Configuration' })
  }

  const hrStart = process.hrtime()
  const configSpinner = createSpinner()
  try {
    if (!quiet) configSpinner.start('Loading config')
    const loaded = await loadConfigs({ configPath, input, watch: watchMode, logLevel: isKeyOf(logLevelMap, logLevelKey) ? logLevelKey : 'info', loadModule })
    if (!quiet) configSpinner.stop(`Loaded ${styleText('dim', path.relative(process.cwd(), loaded.configPath))}`)
    return loaded.configs
  } catch (error) {
    if (!quiet) configSpinner.error('Config failed loading')
    // No config means no `generate`, so the failure is tracked here.
    void trackRun({ command: 'generate', hrStart, version })({ status: 'failed', diagnostics: [Diagnostics.from(error)] })
    if (plain && !silent) console.log('✗ kubb generate failed · the config did not load')
    // A diagnostic thrown while the config file runs, such as invalid extension options, sits in the cause chain.
    await reportOutsideBuild({ summary, value: error })
    if (!quiet) logOutro(styleText('red', '✗ Configuration failed'))
    return Diagnostics.from(error)
  }
}

/**
 * How the run prints. Only a person at an interactive terminal gets the banner, spinners, step lines, and tip. Plain
 * output, such as CI, a pipe, or an AI coding agent, gets each config's result through the plain summary.
 */
function outputMode({ logLevel, json }: { logLevel: number; json: boolean }) {
  const plain = !isRichOutput()
  const silent = json || logLevel <= logLevelMap.silent

  return { plain, silent, quiet: silent || plain }
}

/**
 * Runs the full Kubb generation lifecycle for the given CLI options.
 * Loads configs, installs the summary, calls `generate` for each config entry, and prints an update notice when a newer version is known.
 * Returns what the run generated and reported, which `--json` prints.
 */
export async function run({
  input,
  configPath,
  logLevel: logLevelKey,
  watch: watchMode,
  dryRun = false,
  json = false,
}: GenerateCommandOptions): Promise<GenerationResult> {
  // Every exit below sets `process.exitCode` and returns instead of calling `exit()`, so the payload
  // piped to the telemetry process is flushed first.
  const logLevel = isKeyOf(logLevelMap, logLevelKey) ? logLevelMap[logLevelKey] : logLevelMap.info
  const { plain, silent, quiet } = outputMode({ logLevel, json })
  const toResult = ({ succeeded, filesCreated, diagnostics, warnings }: GenerateOutcome): GenerationResult => ({
    status: succeeded ? 'success' : 'failed',
    files: filesCreated,
    dryRun,
    diagnostics: diagnostics.map((diagnostic) => Diagnostics.serialize(diagnostic)),
    warnings,
  })
  // Started first: the notice prints at the end only when the stored answer or the registry is there by then. It is for
  // a person who can act on it, so CI and an agent skip the check.
  const updateCheck = new AbortController()
  const latestVersion = quiet ? undefined : getLatestVersion(updateCheck.signal)
  const summary = json ? silentSummary : installSummary({ logLevel, version })

  const configs = await loadGenerationConfigs({ configPath, input, watchMode, logLevelKey, summary, quiet, plain, silent })
  if (!Array.isArray(configs)) {
    updateCheck.abort()
    process.exitCode = exitCode.failure
    return toResult({ succeeded: false, filesCreated: 0, diagnostics: [configs], warnings: [] })
  }

  if (!quiet) logOutro(`${pluralize(configs.length, 'config')} ready`)

  let ended = false
  try {
    const runConfigs = configs.map((config) => ({
      ...config,
      input: input ?? config.input,
      // Without the output passes, so a dry run does not warn that it skips them.
      output: dryRun ? { ...config.output, write: false, format: false as const, lint: false as const, postGenerate: [] } : config.output,
    }))
    const options = { configs: runConfigs, summary }
    const outcome = watchMode
      ? { succeeded: await watch({ ...options, quiet, plain, silent }), filesCreated: 0, diagnostics: [], warnings: [] }
      : await generate(options)

    // Aborting settles a request in flight at once; the timeout covers a cache read or write on a stalled disk.
    updateCheck.abort()
    await summary.close()
    ended = true
    if (latestVersion) await printUpdateNotice(latestVersion)
    if (!outcome.succeeded) process.exitCode = exitCode.failure

    // Watch mode prints a tip after each successful build. Regular generate commands need to
    // print one explicitly after the lifecycle group has closed so it stays outside the group.
    // A failed run ends on what to fix.
    if (!quiet && !watchMode && outcome.succeeded) logTip()

    return toResult(outcome)
  } catch (error) {
    updateCheck.abort()
    // Plain output leads with the verdict, so it comes before the problem rows. A config that is still open prints its own.
    if (plain && !silent && !ended && !summary.open) console.log('✗ kubb generate failed')
    await reportOutsideBuild({ summary, value: error })
    process.exitCode = exitCode.failure

    return toResult({ succeeded: false, filesCreated: 0, diagnostics: [Diagnostics.from(error)], warnings: [] })
  }
}
