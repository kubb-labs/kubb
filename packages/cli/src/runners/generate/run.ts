import path from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { styleText } from 'node:util'
import { formatMs, formatters, getElapsedMs, linters } from '@internals/utils'
import {
  Hookable,
  type CLIOptions,
  type Config,
  Diagnostics,
  getInputKind,
  Kubb,
  LOCKFILE_NAME,
  type KubbHooks,
  logLevel as logLevelMap,
  memoryStorage,
} from '@kubb/core'
import { version } from '../../../package.json'
import { type RunResult, trackRun } from '../../telemetry.ts'
import { pluralize } from '../../ui/text.ts'
import { installSummary } from '../../loggers/summary.ts'
import { logIntro, logOutro, logSpacer, logTip } from '../../ui/intro.ts'
import { logError, logInfo, logStep, logWarn } from '../../ui/log.ts'
import { getBanner } from '../../ui/mascot.ts'
import { createSpinner } from '../../ui/spinner.ts'
import { loadConfigs, type LoadConfigsResult } from '../../config.ts'
import { getCheckedRun } from '../../stamp/check.ts'
import { prepareStamp, writeStamp } from '../../stamp/record.ts'
import { isOutdated } from '../../utils/registry.ts'
import { getLatestVersion } from '../../utils/updateCheck.ts'
import type { OutputCheck } from './outputCheck.ts'
import { isRichOutput, nameProcess } from '../../utils/env.ts'
import { exitCode } from '../../utils/exitCode.ts'
import { startWatcher } from './utils.ts'

/** The formatter names from `Config['output'].format`, without `'auto'` (detection, not a tool) and `false` (skip). */
type FormatterName = Exclude<NonNullable<Config['output']['format']>, 'auto' | false>
type LinterName = Exclude<NonNullable<Config['output']['lint']>, 'auto' | false>

// Pinned here, not in `@internals/utils` (which must not import `@kubb/core`): a tool added to the union without a descriptor fails to compile.
formatters satisfies Record<FormatterName, unknown>
linters satisfies Record<LinterName, unknown>

function toRunConfig({ config, input, dryRun }: { config: Config; input?: string; dryRun: boolean }): Config {
  return {
    ...config,
    input: input ?? config.input,
    // Dry-run never touches disk, regardless of the config's own storage driver.
    storage: dryRun ? memoryStorage() : config.storage,
    output: dryRun ? { ...config.output, format: false, lint: false, postGenerate: [] } : config.output,
  }
}

export type GenerateOptions = {
  configs: Array<Config>
  hooks: Hookable<KubbHooks>
  force?: boolean
  lockfile?: boolean
  /**
   * Sends the telemetry event for this run. Watch mode sets it on the first build only, so a session sends one.
   * @default true
   */
  track?: boolean
}

/**
 * Generates the configs and returns whether every build succeeded. Sends one telemetry event for the whole run,
 * with the plugins, files and diagnostics of every config that finished. Its status is `failed` when any config failed.
 */
export async function generate({ configs, hooks, force, lockfile, track = true }: GenerateOptions): Promise<boolean> {
  const hrStart = process.hrtime()
  const results: Array<Required<Pick<RunResult, 'plugins' | 'filesCreated' | 'diagnostics' | 'status'>>> = []
  const untrack = hooks.hook('kubb:generation:end', ({ config, filesCreated = 0, status = 'success', diagnostics = [] }) => {
    results.push({
      plugins: config.plugins.flatMap((p) =>
        p && typeof p === 'object' ? [{ name: p.meta?.name ?? p.name ?? '', options: (p.options ?? {}) as Record<string, unknown> }] : [],
      ),
      filesCreated,
      status,
      diagnostics,
    })
  })
  let succeeded = true
  try {
    for await (const { success, error } of Kubb.generate(configs, { hooks, force, lockfile })) {
      if (error) await Diagnostics.emit(hooks, error)
      succeeded &&= success
    }
  } finally {
    untrack()
    // Not awaited: a detached process sends the request, so it never delays the summary or the exit.
    // A config that fails before `kubb:generation:end`, such as an invalid config, is missing from `results`.
    if (track && (results.length > 0 || !succeeded)) {
      void trackRun({ command: 'generate', hrStart })({
        plugins: results.flatMap((result) => result.plugins),
        filesCreated: results.reduce((total, result) => total + result.filesCreated, 0),
        status: succeeded && results.every((result) => result.status === 'success') ? 'success' : 'failed',
        diagnostics: results.flatMap((result) => result.diagnostics),
      })
    }
  }
  return succeeded
}

export type GenerateCommandOptions = {
  input?: string
  configPath?: string
  logLevel: string
  watch: boolean
  dryRun?: boolean
  /**
   * Generates in memory and compares the result with `output.path` through `kubb-lock.json`. Nothing is written.
   * The run exits with 1 when the output is out of date and with 2 when it fails.
   */
  check?: boolean
  /**
   * Generates even when `kubb-lock.json` says the output is up to date.
   */
  force?: boolean
  /** `false` leaves `kubb-lock.json` unread and unwritten. */
  lockfile: boolean
}

/** Upper bound in milliseconds for the update check's cache read or write once generation is done. */
const UPDATE_WAIT_MS = 1_000

/** `promise`'s value, or `undefined` when it takes longer than `ms`. */
function withTimeout<T>({ promise, ms }: { promise: Promise<T>; ms: number }): Promise<T | undefined> {
  const timer = new AbortController()
  const timeout = delay(ms, undefined, { signal: timer.signal }).catch(() => undefined)
  return Promise.race([promise, timeout]).finally(() => timer.abort())
}

async function checkForUpdate({ hooks, latestVersion }: { hooks: Hookable<KubbHooks>; latestVersion: string | undefined }): Promise<void> {
  if (latestVersion && isOutdated({ installed: version, latest: latestVersion })) {
    await Diagnostics.emit(hooks, Diagnostics.update({ currentVersion: version, latestVersion }))
  }
}

/**
 * Generates the configs, then again whenever a local `input` file changes. Resolves only once
 * watching ends, on Ctrl+C (`SIGINT`) or `SIGTERM`, so the caller ends the lifecycle once. A signal sets the exit code to 130 or 143. Returns whether the build succeeded
 * when there is no file to watch.
 */
async function watch({
  configs,
  hooks,
  quiet,
  plain,
  silent,
  lockfile,
}: GenerateOptions & { quiet: boolean; plain: boolean; silent: boolean }): Promise<boolean> {
  // Plain output also says whether the run watches.
  const announces = !quiet || (plain && !silent)
  const watchPaths = [...new Set(configs.flatMap(({ input }) => (typeof input === 'string' && getInputKind(input) === 'file' ? [input] : [])))]
  if (!watchPaths.length) {
    if (announces) logWarn('Watch mode only follows a local `input` file, so the configs are generated once.')
    return generate({ configs, hooks, lockfile })
  }
  nameProcess()

  const watched = watchPaths.map((watchPath) => path.relative(process.cwd(), watchPath)).join(', ')
  const label = styleText('yellow', `Watching ${watched}`)
  let first = true
  // Don't removeAll() between builds, that would also drop logger and lifecycle
  // listeners. Plugin listeners are already disposed by safeBuild's dispose()
  // in its finally block, so re-running generate() on the same hooks emitter is safe.
  let tracked = false
  const build = async () => {
    const hrStart = process.hrtime()
    // Every config builds again, since an edited spec can change what the configs share.
    const succeeded = await generate({ configs, hooks, lockfile, track: !tracked })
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
  const rebuild = (): Promise<void> => {
    if (pending) return queue
    pending = true
    queue = queue
      .then(() => {
        pending = false
        return build()
      })
      .catch((error) => void Diagnostics.emit(hooks, error))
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
 * Starts a check for `--check`, which cannot run with `--watch`. With a check, exit code 1 means
 * "out of date", so a failure moves to 2. The check loads only then.
 */
async function startOutputCheck({ check = false, lockfile }: Pick<GenerateCommandOptions, 'check' | 'lockfile'>): Promise<{
  outputCheck?: OutputCheck
  failureExitCode: number
}> {
  if (!check) return { failureExitCode: 1 }

  const { createOutputCheck } = await import('./outputCheck.ts')
  return { outputCheck: createOutputCheck({ lockfile }), failureExitCode: 2 }
}

// `--check` wins over `--dry-run`: it writes nothing either.
function toRunConfigs({
  configs,
  input,
  dryRun = false,
  outputCheck,
}: {
  configs: Array<Config>
  input?: string
  dryRun?: boolean
  outputCheck?: OutputCheck
}) {
  if (outputCheck) return outputCheck.prepare(configs.map((config) => toRunConfig({ config, input, dryRun: false })))

  return configs.map((config) => toRunConfig({ config, input, dryRun }))
}

/** A run that failed, or a check that found stale files, ends on what to fix, not on a tip. */
function showsTip({
  quiet,
  watchMode,
  succeeded,
  outputCheck,
}: {
  quiet: boolean
  watchMode: boolean
  succeeded: boolean
  outputCheck?: OutputCheck
}): boolean {
  return !quiet && !watchMode && succeeded && !outputCheck?.changed
}

/**
 * Ends a run and sets the exit code. A check that succeeded exits with 1 when the output is out of date.
 */
function reportOutcome({ succeeded, failureExitCode, outputCheck }: { succeeded: boolean; failureExitCode: number; outputCheck?: OutputCheck }): void {
  if (!succeeded) {
    process.exitCode = failureExitCode
    return
  }
  if (outputCheck?.changed) process.exitCode = 1
}

async function isUpToDate(configs: ReadonlyArray<Config>): Promise<boolean> {
  for (const config of configs) {
    if (!(await Kubb.isUpToDate(config))) return false
  }

  return true
}

const UP_TO_DATE = `✓ kubb generate · up to date (${LOCKFILE_NAME}) · nothing generated. Pass --force to generate anyway.`

async function generateOrSkip({
  configs,
  loaded,
  hooks,
  quiet,
  force,
  lockfile,
  watchMode,
  canSkip,
  plain,
  silent,
}: GenerateOptions & { loaded: LoadConfigsResult; quiet: boolean; watchMode: boolean; canSkip: boolean; plain: boolean; silent: boolean }): Promise<boolean> {
  // Only a run that `bin/kubb.js` checked for a stamp writes one. Collected before the lockfile check, so a file edited while it runs never matches.
  const checkedRun = canSkip ? getCheckedRun() : undefined
  const stamp =
    checkedRun && loaded.trace
      ? prepareStamp({
          cwd: checkedRun.cwd,
          configPath: loaded.configPath,
          searched: loaded.searched,
          roots: configs.map((config) => config.root),
          trace: loaded.trace,
          message: silent || (!plain && quiet) ? null : UP_TO_DATE,
        })
      : undefined

  if (canSkip && (await isUpToDate(configs))) {
    if (plain && !silent) console.log(UP_TO_DATE)
    else if (!quiet) logStep(`${LOCKFILE_NAME} is up to date, generation is skipped. Use --force to generate anyway.`)
    // The next run with these arguments reads the stamp first and ends before the CLI loads.
    if (checkedRun && stamp) writeStamp({ ...checkedRun, stamp })
    return true
  }

  return watchMode ? watch({ configs, hooks, quiet, plain, silent, lockfile }) : generate({ configs, hooks, force, lockfile })
}

/** Reports an error that ended the run. */
async function reportCrash({
  error,
  hooks,
  plain,
  silent,
  ended,
}: {
  error: unknown
  hooks: Hookable<KubbHooks>
  plain: boolean
  silent: boolean
  ended: boolean
}): Promise<void> {
  // Plain output leads with the verdict, so it comes before the problem rows.
  if (plain && !silent && !ended) console.log('✗ kubb generate failed')
  await Diagnostics.emit(hooks, error)
}

/** Reports a config that failed to load. The summary is not installed yet, so it is installed here to print it. */
async function reportConfigFailure({
  error,
  hooks,
  logLevel,
  quiet,
  plain,
}: {
  error: unknown
  hooks: Hookable<KubbHooks>
  logLevel: number
  quiet: boolean
  plain: boolean
}): Promise<void> {
  installSummary({ hooks, logLevel })
  if (plain && logLevel > logLevelMap.silent) console.log('✗ kubb generate failed · the config did not load')
  // A diagnostic thrown while the config file runs, such as invalid extension options, sits in the cause chain.
  await Diagnostics.emit(hooks, error)
  if (!quiet) logOutro(styleText('red', '✗ Configuration failed'))
}

/**
 * Loads the configs after printing the banner. A failure is reported through the summary, and the result is `undefined`.
 */
async function loadGenerationConfigs({
  configPath,
  input,
  watchMode,
  logLevelKey,
  hooks,
  logLevel,
  quiet,
  plain,
}: {
  configPath?: string
  input?: string
  watchMode: boolean
  logLevelKey: string
  hooks: Hookable<KubbHooks>
  logLevel: number
  quiet: boolean
  plain: boolean
}): Promise<LoadConfigsResult | undefined> {
  if (!quiet) console.log(getBanner(version, 'generate'))

  if (!quiet) logIntro({ title: 'Configuration' })

  const configSpinner = createSpinner()
  try {
    if (!quiet) configSpinner.start('Loading config')
    const loaded = await loadConfigs({ configPath, input, watch: watchMode, logLevel: logLevelKey as CLIOptions['logLevel'] })
    if (!quiet) configSpinner.stop(`Loaded ${styleText('dim', path.relative(process.cwd(), loaded.configPath))}`)
    return loaded
  } catch (error) {
    if (!quiet) configSpinner.error('Config failed loading')
    await reportConfigFailure({ error, hooks, logLevel, quiet, plain })
    return undefined
  }
}

/**
 * How the run prints. Only a person at an interactive terminal gets the banner, spinners, step lines, and tip. Plain
 * output, such as CI, a pipe, or an AI coding agent, gets each config's result through the plain summary.
 */
function outputMode({ logLevel }: { logLevel: number }) {
  const plain = !isRichOutput()
  const silent = logLevel <= logLevelMap.silent

  return { plain, silent, quiet: silent || plain }
}

/**
 * Runs the full Kubb generation lifecycle for the given CLI options.
 * Loads configs, installs the summary, calls `generate` for each config entry, and prints an update notice when a newer version is known.
 */
export async function run({
  input,
  configPath,
  logLevel: logLevelKey,
  watch: watchMode,
  dryRun,
  check,
  force,
  lockfile,
}: GenerateCommandOptions): Promise<void> {
  // Every exit below sets `process.exitCode` and returns instead of calling `exit()`, so the payload
  // piped to the telemetry process is flushed first.
  if (check && watchMode) {
    logError('--check cannot run with --watch. Remove one of them.')
    process.exitCode = exitCode.usage
    return
  }
  const { outputCheck, failureExitCode } = await startOutputCheck({ check, lockfile })

  // Started first: the notice prints at the end only when the stored answer or the registry is there by then.
  const updateCheck = new AbortController()
  const latestVersion = getLatestVersion(updateCheck.signal)
  const logLevel = logLevelMap[logLevelKey as keyof typeof logLevelMap] ?? logLevelMap.info
  const hooks = new Hookable<KubbHooks>()

  const { plain, silent, quiet } = outputMode({ logLevel })

  const loaded = await loadGenerationConfigs({ configPath, input, watchMode, logLevelKey, hooks, logLevel, quiet, plain })
  if (!loaded) {
    updateCheck.abort()
    process.exitCode = failureExitCode
    return
  }

  const { configs } = loaded

  installSummary({ hooks, logLevel, dryRun, outputCheck, lockfile })

  await hooks.callHook('kubb:lifecycle:start', { version })

  if (!quiet) logOutro(`${pluralize(configs.length, 'config')} ready`)

  let ended = false
  try {
    const runConfigs = toRunConfigs({ configs, input, dryRun, outputCheck })
    const canSkip = ![force, watchMode, dryRun, outputCheck, !lockfile].some(Boolean)
    const succeeded = await generateOrSkip({ configs: runConfigs, loaded, hooks, quiet, force, lockfile, watchMode, canSkip, plain, silent })

    // Aborting settles a request in flight at once; the timeout covers a cache read or write on a stalled disk.
    updateCheck.abort()
    await checkForUpdate({ hooks, latestVersion: await withTimeout({ promise: latestVersion, ms: UPDATE_WAIT_MS }) })

    await hooks.callHook('kubb:lifecycle:end')
    ended = true
    reportOutcome({ succeeded, failureExitCode, outputCheck })

    // Watch mode prints a tip after each successful build. Regular generate commands need to
    // print one explicitly after the lifecycle group has closed so it stays outside the group.
    if (showsTip({ quiet, watchMode, succeeded, outputCheck })) {
      logTip()
    }
  } catch (error) {
    updateCheck.abort()
    await reportCrash({ error, hooks, plain, silent, ended })
    process.exitCode = failureExitCode
  }
}
