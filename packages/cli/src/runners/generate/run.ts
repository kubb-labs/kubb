import path from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { styleText } from 'node:util'
import { formatMs, formatters, getElapsedMs, linters } from '@internals/utils'
import {
  buildFailedReport,
  Hookable,
  type CLIOptions,
  cliReporter,
  type Config,
  Diagnostics,
  fileReporter,
  getInputKind,
  htmlReporter,
  jsonReporter,
  Kubb,
  LOCKFILE_NAME,
  type KubbHooks,
  logLevel as logLevelMap,
  memoryStorage,
  type Reporter,
  type ReporterName,
} from '@kubb/core'
import { version } from '../../../package.json'
import { type RunResult, trackRun } from '../../telemetry.ts'
import { pluralize } from '../../ui/text.ts'
import installReporters, { selectReporters } from '../../loggers/reporters.ts'
import { createAgentWriter } from '../../loggers/agentWriter.ts'
import { createPlainWriter } from '../../loggers/plainWriter.ts'
import type { LoggerWriter } from '../../loggers/types.ts'
import { logIntro, logOutro, logSpacer, logTip } from '../../ui/intro.ts'
import { logError, logInfo, logStep, logWarn } from '../../ui/log.ts'
import { logBanner } from '../../ui/mascot.ts'
import { createSpinner } from '../../ui/spinner.ts'
import { loadConfigs } from '../../config.ts'
import { isOutdated } from '../../utils/registry.ts'
import { getLatestVersion } from '../../utils/updateCheck.ts'
import type { OutputCheck } from './outputCheck.ts'
import { nameProcess } from '../../utils/env.ts'
import { exitCode } from '../../utils/exitCode.ts'
import { type BuildDiff, type BuildSnapshot, createBuildTracker, diffBuilds, startWatcher } from './utils.ts'
import { CTRL_C, createKeyListener } from '../../utils/keys.ts'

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
  reporters?: Array<ReporterName>
  /**
   * Prints for an AI coding agent: no banner, steps, or progress, and each config's result on the first line of its
   * summary. The command sets it when it detects an agent. Ignored when `reporters` leaves out `cli`, or includes
   * `json`, which owns stdout.
   */
  agent?: boolean
  dryRun?: boolean
  /**
   * Generates in memory and compares the result with `output.path` through `kubb-lock.json`. Nothing is written.
   * The run exits with 1 when the output is out of date and with 2 when it fails.
   */
  check?: boolean
  /**
   * Prints a unified diff for each file `check` finds out of date. Needs `check`.
   */
  diff?: boolean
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

/** Prints `Rebuilt in 1.2s · +1 schema -2 operations`, without the names part when the spec kept the same names. */
function logRebuild({ diff: { schemas, operations }, durationMs }: { diff: BuildDiff; durationMs: number }): void {
  const specChange = [
    schemas.added && styleText('green', `+${pluralize(schemas.added, 'schema')}`),
    schemas.removed && styleText('red', `-${pluralize(schemas.removed, 'schema')}`),
    operations.added && styleText('green', `+${pluralize(operations.added, 'operation')}`),
    operations.removed && styleText('red', `-${pluralize(operations.removed, 'operation')}`),
  ]
    .filter(Boolean)
    .join(' ')
  logStep([`Rebuilt in ${formatMs(durationMs)}`, specChange].filter(Boolean).join(styleText('dim', ' · ')))
}

/**
 * Generates the configs, then again whenever a local `input` file changes. Resolves only once
 * watching ends, on `q`, Ctrl+C, `SIGINT`, or `SIGTERM`, so the caller ends the lifecycle and drains
 * the reporters once. A signal sets the exit code to 130 or 143. Returns whether the build succeeded
 * when there is no file to watch.
 */
async function watch({ configs, hooks, quiet, lockfile }: GenerateOptions & { quiet: boolean }): Promise<boolean> {
  const watchPaths = [...new Set(configs.flatMap(({ input }) => (typeof input === 'string' && getInputKind(input) === 'file' ? [input] : [])))]
  if (!watchPaths.length) {
    if (!quiet) logWarn('Watch mode only follows a local `input` file, so the configs are generated once.')
    return generate({ configs, hooks, lockfile })
  }
  nameProcess()

  const label = styleText('yellow', `Watching ${watchPaths.map((watchPath) => path.relative(process.cwd(), watchPath)).join(', ')}`)
  const tracker = createBuildTracker(hooks)
  let previous: BuildSnapshot | undefined
  // Don't removeAll() between builds, that would also drop logger and lifecycle
  // listeners. Plugin listeners are already disposed by safeBuild's dispose()
  // in its finally block, so re-running generate() on the same hooks emitter is safe.
  let tracked = false
  const build = async () => {
    const hrStart = process.hrtime()
    // Every config builds again, since an edited spec can change what the configs share.
    const succeeded = await generate({ configs, hooks, lockfile, track: !tracked })
    tracked = true
    const snapshot = tracker.take()
    if (previous && !quiet) logRebuild({ diff: diffBuilds(previous, snapshot), durationMs: getElapsedMs(hrStart) })
    previous = snapshot

    // `json` owns stdout, and an agent reads only the results, so the step line and the tip stay out.
    if (!quiet) logStep(armKeys ? `${label}  ${styleText('dim', 'r rebuild · q quit')}` : label)
    armKeys?.()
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
  const keys = quiet ? undefined : createKeyListener({ keys: { r: () => void rebuild(), q: () => end(0), [CTRL_C]: () => end(exitCode.sigint) } })
  const armKeys = keys?.arm
  const onInterrupt = () => end(exitCode.sigint)
  const onTerminate = () => end(exitCode.sigterm)
  process.once('SIGINT', onInterrupt)
  process.once('SIGTERM', onTerminate)

  try {
    // The watcher ignores its startup state, so run the first build here. A failing one keeps watching so the user can fix the input.
    await rebuild()
    const stopWatching = await startWatcher(watchPaths, rebuild, { info: logInfo, error: logError })
    const code = await ended
    // Keys stop first, so a late `r` cannot queue a build after the drain below.
    keys?.restore()
    await stopWatching()
    // A build that is still running finishes, so its report is part of the final drain.
    await queue
    if (code) process.exitCode = code
    return true
  } finally {
    process.off('SIGINT', onInterrupt)
    process.off('SIGTERM', onTerminate)
    keys?.restore()
  }
}

/**
 * Starts a check for `--check`, which cannot run with `--watch`. With a check, exit code 1 means
 * "out of date", so a failure moves to 2. The check and its `diff` dependency load only then.
 */
async function startOutputCheck({ check = false, diff = false, lockfile }: Pick<GenerateCommandOptions, 'check' | 'diff' | 'lockfile'>): Promise<{
  outputCheck?: OutputCheck
  failureExitCode: number
}> {
  if (!check) return { failureExitCode: 1 }

  const { createOutputCheck } = await import('./outputCheck.ts')
  return { outputCheck: createOutputCheck({ diff, lockfile }), failureExitCode: 2 }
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

// stdout belongs to the `json` report, so the warning goes to stderr.
function warnMissingLockfile({ lockfile }: { lockfile: boolean }): void {
  const message = lockfile
    ? `No readable ${LOCKFILE_NAME} found, so a file the formatter or linter changed shows as out of date. Run \`kubb generate\` and commit ${LOCKFILE_NAME}.`
    : `--check cannot recognize formatted output with --no-lockfile. Remove --no-lockfile to compare through ${LOCKFILE_NAME}.`
  console.error(message)
}

/** Without the `cli` summary, the diffs go out raw: to stderr in `json` mode, to stdout with `--silent`. */
function printRawDiffs({ outputCheck, json, silent }: { outputCheck: OutputCheck; json: boolean; silent: boolean }): void {
  if (!json && !silent) return
  for (const patch of outputCheck.patches) (json ? console.error : console.log)(patch)
}

/**
 * Ends a run: prints the diffs of a check and sets the exit code. A check that succeeded exits with 1
 * when the output is out of date. stdout belongs to the `json` report, so the diffs go to stderr there.
 */
function reportOutcome({
  succeeded,
  failureExitCode,
  outputCheck,
  json,
  silent,
  lockfile,
}: {
  succeeded: boolean
  failureExitCode: number
  outputCheck?: OutputCheck
  json: boolean
  silent: boolean
  lockfile: boolean
}): void {
  if (outputCheck && succeeded) printRawDiffs({ outputCheck, json, silent })
  if (outputCheck?.missingLockfile && json && !silent) warnMissingLockfile({ lockfile })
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

async function generateOrSkip({
  configs,
  hooks,
  quiet,
  force,
  lockfile,
  watchMode,
  canSkip,
  agent,
}: GenerateOptions & { quiet: boolean; watchMode: boolean; canSkip: boolean; agent: boolean }): Promise<boolean> {
  if (canSkip && (await isUpToDate(configs))) {
    if (agent) console.log(`✓ kubb generate · up to date (${LOCKFILE_NAME}) · nothing generated. Pass --force to generate anyway.`)
    else if (!quiet) logStep(`${LOCKFILE_NAME} is up to date, generation is skipped. Use --force to generate anyway.`)
    return true
  }

  return watchMode ? watch({ configs, hooks, quiet, lockfile }) : generate({ configs, hooks, force, lockfile })
}

/**
 * Reports an error that ended the run. Once the reporters drained, stdout already holds their report, so only the
 * diagnostic is emitted.
 */
async function reportCrash({
  error,
  hooks,
  json,
  agent,
  drained,
}: {
  error: unknown
  hooks: Hookable<KubbHooks>
  json: boolean
  agent: boolean
  drained: boolean
}): Promise<void> {
  // The first line is the verdict an agent reads, so it comes before the problem rows.
  if (agent && !drained) console.log('✗ kubb generate failed')
  await Diagnostics.emit(hooks, error)
  if (json && !drained) printFailedJsonReport(error)
}

/**
 * Prints the `json` report of a run that failed before any config generated, such as a config that does not load, so
 * stdout still holds one JSON array: one report with `status: "failed"`, empty counts, and the diagnostic.
 */
function printFailedJsonReport(error: unknown): void {
  process.stdout.write(`${JSON.stringify([buildFailedReport(Diagnostics.from(error))], null, 2)}\n`)
}

/**
 * Reports a config that failed to load. No reporter is installed yet, so `cli` prints it, unless `json` owns the output:
 * its stderr log prints it then.
 */
async function reportConfigFailure({
  error,
  hooks,
  logLevel,
  quiet,
  json,
  agent,
  writer,
}: {
  error: unknown
  hooks: Hookable<KubbHooks>
  logLevel: number
  quiet: boolean
  json: boolean
  agent: boolean
  writer?: LoggerWriter
}): Promise<void> {
  if (!json) installReporters({ hooks, logLevel, reporters: [cliReporter], writer })
  if (agent) console.log('✗ kubb generate failed · the config did not load')
  // A diagnostic thrown while the config file runs, such as invalid extension options, sits in the cause chain.
  await Diagnostics.emit(hooks, error)
  if (json) printFailedJsonReport(error)
  if (!quiet) logOutro(styleText('red', '✗ Configuration failed'))
}

/**
 * Loads the configs while the banner plays. A failure has no reporter installed yet, so it is reported
 * through the default `cli` reporter, and the result is `undefined`.
 */
async function loadConfigsWithBanner({
  configPath,
  input,
  watchMode,
  logLevelKey,
  cliReporters,
  hooks,
  logLevel,
  quiet,
  json,
  agent,
  writer,
}: {
  configPath?: string
  input?: string
  watchMode: boolean
  logLevelKey: string
  cliReporters?: Array<ReporterName>
  hooks: Hookable<KubbHooks>
  logLevel: number
  quiet: boolean
  json: boolean
  agent: boolean
  writer?: LoggerWriter
}): Promise<Array<Config> | undefined> {
  // Once the config settles the banner jumps to its last frame, so no frame lands between log lines.
  const bannerCut = new AbortController()
  const banner = quiet ? undefined : logBanner({ version, signal: bannerCut.signal })
  const loading = loadConfigs({ configPath, input, watch: watchMode, logLevel: logLevelKey as CLIOptions['logLevel'], reporters: cliReporters })
  // Handles a rejection here too, so it does not count as unhandled while the banner plays.
  void loading.then(
    () => bannerCut.abort(),
    () => bannerCut.abort(),
  )
  await banner

  if (!quiet) logIntro({ title: 'Configuration' })

  const configSpinner = createSpinner()
  try {
    if (!quiet) configSpinner.start('Loading config')
    const loaded = await loading
    if (!quiet) configSpinner.stop(`Loaded ${styleText('dim', path.relative(process.cwd(), loaded.configPath))}`)
    return loaded.configs
  } catch (error) {
    if (!quiet) configSpinner.error('Config failed loading')
    await reportConfigFailure({ error, hooks, logLevel, quiet, json, agent, writer })
    return undefined
  }
}

/**
 * How the run prints. `json` owns stdout, so the command writes nothing of its own around it. An agent gets the
 * logger's agent writer, which prints each config's result through `cli`, so the banner, spinners, and step lines would
 * only cost tokens. A run without `cli` prints as it does for a person.
 */
function outputMode({ requestedNames, logLevel, agent: isAgentRun }: { requestedNames: ReadonlyArray<ReporterName>; logLevel: number; agent: boolean }) {
  const json = requestedNames.includes('json')
  const agent = !json && isAgentRun && requestedNames.includes('cli')
  const writer: LoggerWriter | undefined = agent ? createAgentWriter((line) => console.log(line)) : undefined

  return { json, agent, quiet: logLevel <= logLevelMap.silent || json || agent, writer }
}

/**
 * The reporters to run: the config's own, or the built-ins `defineConfig` registers when it has none, narrowed to
 * `requestedNames`. An agent reads the `cli` summary, so it gets `cli` even from a config that registers reporters
 * without it.
 */
function pickReporters({ configs, requestedNames, agent }: { configs: Array<Config>; requestedNames: Array<ReporterName>; agent: boolean }): Array<Reporter> {
  const configured = configs[0]?.reporters?.length ? configs[0].reporters : [cliReporter, jsonReporter, fileReporter, htmlReporter]
  const available = agent && !configured.some((reporter) => reporter.name === 'cli') ? [...configured, cliReporter] : configured

  return selectReporters(available, requestedNames)
}

/**
 * Runs the full Kubb generation lifecycle for the given CLI options.
 * Loads configs, sets up the reporters (CLI `--reporter` picks which of `config.reporters` to trigger),
 * calls `generate` for each config entry, and prints an update notice when a newer version is known.
 */
export async function run({
  input,
  configPath,
  logLevel: logLevelKey,
  watch: watchMode,
  reporters: cliReporters,
  agent: isAgentRun = false,
  dryRun,
  check,
  diff,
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
  const { outputCheck, failureExitCode } = await startOutputCheck({ check, diff, lockfile })

  // Started first: the notice prints at the end only when the stored answer or the registry is there by then.
  const updateCheck = new AbortController()
  const latestVersion = getLatestVersion(updateCheck.signal)
  const logLevel = logLevelMap[logLevelKey as keyof typeof logLevelMap] ?? logLevelMap.info
  const hooks = new Hookable<KubbHooks>()

  // CLI `--reporter` selects which reporters to trigger by name, defaulting to `cli`. `defineConfig` registers the
  // built-in reporters on the config; a config exported without it falls back to them below.
  const requestedNames: Array<ReporterName> = cliReporters?.length ? cliReporters : ['cli']

  const { json, agent, quiet, writer } = outputMode({ requestedNames, logLevel, agent: isAgentRun })

  // The run log goes to stderr in `json` mode, so an error with no report entry is never silent and stdout stays one JSON document.
  if (json) installReporters({ hooks, logLevel, reporters: [cliReporter], writer: createPlainWriter(console.error) })

  const configs = await loadConfigsWithBanner({ configPath, input, watchMode, logLevelKey, cliReporters, hooks, logLevel, quiet, json, agent, writer })
  if (!configs) {
    updateCheck.abort()
    process.exitCode = failureExitCode
    return
  }

  const reporters = pickReporters({ configs, requestedNames, agent })
  installReporters({ hooks, logLevel, reporters, writer, dryRun, outputCheck, lockfile })

  await hooks.callHook('kubb:lifecycle:start', { version })

  if (!quiet) logOutro(`${pluralize(configs.length, 'config')} ready`)

  let drained = false
  try {
    const runConfigs = toRunConfigs({ configs, input, dryRun, outputCheck })
    // Only `cli` can do without the results of a build. The others report on each config.
    const canSkip = ![force, watchMode, dryRun, outputCheck, !lockfile].some(Boolean) && requestedNames.every((name) => name === 'cli')
    const succeeded = await generateOrSkip({ configs: runConfigs, hooks, quiet, force, lockfile, watchMode, canSkip, agent })

    // Aborting settles a request in flight at once; the timeout covers a cache read or write on a stalled disk.
    updateCheck.abort()
    await checkForUpdate({ hooks, latestVersion: await withTimeout({ promise: latestVersion, ms: UPDATE_WAIT_MS }) })

    await hooks.callHook('kubb:lifecycle:end')
    drained = true
    reportOutcome({ succeeded, failureExitCode, outputCheck, json, silent: logLevel <= logLevelMap.silent, lockfile })

    // Watch mode prints a tip after each successful build. Regular generate commands need to
    // print one explicitly after the lifecycle group has closed so it stays outside the group.
    if (showsTip({ quiet, watchMode, succeeded, outputCheck })) {
      logTip()
    }
  } catch (error) {
    updateCheck.abort()
    await reportCrash({ error, hooks, json, agent, drained })
    process.exitCode = failureExitCode
  }
}
