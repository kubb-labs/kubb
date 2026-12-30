import { relative, resolve } from 'node:path'
import {
  configProblem,
  getElapsedMs,
  getInputPath,
  INVALID_CONFIG_HELP,
  isPathInside,
  nextTurn,
  positionInSpec,
  read,
  relativeStoragePath,
  toPosixPath,
} from '@internals/utils'
import type { InputNode } from '@kubb/ast'
import { version as kubbVersion } from '../package.json'
import type { Adapter } from './adapter.ts'
import { host } from './host.ts'
import type { DiagnosticPosition } from './formatDiagnostic.ts'
import { type Diagnostic, type DiagnosticError, Diagnostics, type ProblemDiagnostic } from './diagnostics.ts'
import { detectSharedSchemas, type SharedSchemas } from './detectSharedSchemas.ts'
import { serializeConfig, hashInputs, outputToolPackages, type LockfileInputs } from './lockfileInputs.ts'
import { Driver } from './driver.ts'
import { createLockfile, type Lockfile } from './lockfile.ts'
import type { Config, GeneratedFile, KubbGenerationEndContext, KubbHooks, UserConfig } from './types.ts'
import type { GitInputOptions } from './gitInput.ts'
import { getInputKind } from './input.ts'
import { Hookable } from './hookable.ts'
import { runOutputPasses, type RunOutputPassesOptions } from './output/runOutputPasses.ts'
import { getOutputDir, getSharedDir } from './outputPaths.ts'
import { createRun, type Run } from './run.ts'

function resolveConfig(userConfig: UserConfig): Config {
  return {
    ...userConfig,
    root: userConfig.root || host.cwd(),
    output: {
      write: true,
      format: false,
      lint: false,
      defaultBanner: 'simple',
      ...userConfig.output,
    },
    plugins: userConfig.plugins ?? [],
  }
}

// The first problem that stops `config` from building.
function findConfigError(config: Config): DiagnosticError | undefined {
  const problem = configProblem(config.output)
  return problem ? invalidConfigError(problem) : undefined
}

function invalidConfigError(message: string): DiagnosticError {
  return new Diagnostics.Error({
    code: Diagnostics.code.invalidConfig,
    severity: 'error',
    message,
    help: INVALID_CONFIG_HELP,
    location: { kind: 'config' },
  })
}

// The output path sets unnamed configs apart.
const lockfileKey = ({ name, root, output }: Pick<Config, 'name' | 'root' | 'output'>): string =>
  name ?? toPosixPath(relative(root, resolve(root, output.path)))

// `null` when the adapter lists no files for a spec that is a file. `sources` are the ones this run's parse returned.
function readSources({ adapter, input, sources }: Pick<Config, 'adapter' | 'input'> & { sources: Array<string> | undefined }): Array<string> | null {
  if (!adapter) return []
  if (!sources) return null
  if (!sources.length && typeof input === 'string') return null

  return sources
}

// `undefined` for a run without `kubb-lock.json`, or one that writes no file.
async function openLockfile({ config, enabled = true }: { config: Config; enabled?: boolean }): Promise<Lockfile | undefined> {
  if (!enabled || config.output.write === false) return undefined

  return createLockfile({ root: config.root })
}

async function satisfiesLockfile({ config, lockfile }: { config: Config; lockfile: Lockfile }): Promise<boolean> {
  const recorded = lockfile.inputs(lockfileKey(config))
  const configText = recorded && serializeConfig(config)
  if (!recorded || !configText) return false

  return (await hashInputs({ root: config.root, configText, sources: recorded.sources, tools: outputToolPackages(config.output) }))?.hash === recorded.hash
}

// Throws `KUBB_CLEAN_ROOT` when a directory `output.clean` empties is the project root or a parent of it.
function resolveCleanPaths({ config, cleanShared }: { config: Config; cleanShared: boolean }): Array<string> {
  const dirsToClean: Array<[option: string, dir: string]> = []
  const sharedDir = getSharedDir(config)
  if (config.output.clean) dirsToClean.push(['output.path', getOutputDir(config)])
  if (sharedDir && cleanShared) dirsToClean.push(['shared.path', sharedDir])

  // clean only removes generated code. Refuse when the output resolves to the project root or
  // an ancestor of it, otherwise the wipe would delete kubb.config and every source file.
  for (const [option, dir] of dirsToClean) {
    if (!isPathInside(config.root, dir)) continue
    throw new Diagnostics.Error({
      code: Diagnostics.code.cleanRoot,
      severity: 'error',
      message: `output.clean cannot delete "${dir}" because it is the project root or a parent of it.`,
      help: `Point \`${option}\` at a subdirectory such as \`./src/gen\` so clean only removes generated code.`,
      location: { kind: 'config' },
    })
  }
  return dirsToClean.map(([, dir]) => dir)
}

/**
 * Whether anything runs over the output directory after the files are written. Only then can the
 * bytes on disk stop matching what Kubb wrote, which is what the lockfile exists to track.
 */
export function hasOutputPasses({ output }: Pick<Config, 'output'>): boolean {
  return output.write !== false && Boolean(output.format || output.lint || output.postGenerate?.length)
}

type Spec = { adapter: Adapter; source: string; file: string }

// The local spec file of `config`, with its path relative to `config.root`. `undefined` for a URL, inline data, an
// adapter that cannot locate, or a file outside the root, whose path stays on this machine.
async function readSpec(config: Config): Promise<Spec | undefined> {
  const input = getInputPath(config)
  if (!input || !config.adapter?.locate || getInputKind(input) !== 'file') return undefined

  const absolute = resolve(config.root, input)
  if (!isPathInside(absolute, config.root)) return undefined

  const source = await read(absolute).catch(() => undefined)
  return source === undefined ? undefined : { adapter: config.adapter, source, file: relativeStoragePath({ root: config.root, filePath: absolute }) }
}

function locate({ spec, diagnostic }: { spec: Spec | undefined; diagnostic: ProblemDiagnostic }): DiagnosticPosition | undefined {
  if (!spec || !diagnostic.location) return undefined

  const position = positionInSpec({ adapter: spec.adapter, source: spec.source, location: diagnostic.location })
  return position && { file: spec.file, line: position.line, column: position.column }
}

/**
 * Warns when output passes are configured but skipped because `output.write` is `false`.
 */
async function reportSkippedPasses({ config, hooks, run }: { config: Config; hooks: Hookable<KubbHooks>; run: Run }): Promise<Array<Diagnostic>> {
  const { format, lint, postGenerate } = config.output
  const skipped: Array<string> = []
  if (format) skipped.push('output.format')
  if (lint) skipped.push('output.lint')
  if (postGenerate?.length) skipped.push('output.postGenerate')
  const code = Diagnostics.code.outputPassesSkipped
  if (skipped.length === 0 || config.diagnostics?.ignore?.includes(code)) return []
  const diagnostic: Diagnostic = {
    code,
    severity: 'warning',
    message: `Skipped ${skipped.join(', ')} because \`output.write\` is \`false\`, so no file is on disk.`,
    location: { kind: 'config' },
  }
  await Diagnostics.emit(hooks, diagnostic)
  await Diagnostics.emit(run, diagnostic)
  return [diagnostic]
}

// A run whose events nobody can read, so none are queued.
function createClosedRun(): Run {
  const run = createRun()
  run.close()

  return run
}

async function* closeAfter({
  run,
  results,
}: {
  run: Run
  results: AsyncGenerator<ConfigGenerateResult, void, void>
}): AsyncGenerator<ConfigGenerateResult, void, void> {
  try {
    yield* results
  } finally {
    run.close()
  }
}

function toGenerateRun({ run, results }: { run: Run; results: AsyncGenerator<ConfigGenerateResult, void, void> }): GenerateRun {
  return Object.assign(results, { events: run.events, cancel: (reason?: unknown) => run.cancel(reason) })
}

function toFailedBuild(error: unknown): BuildResult {
  return { files: [], diagnostics: [Diagnostics.from(error)], input: null, document: null }
}

function toBuildError(diagnostics: Array<Diagnostic>): AggregateError {
  const errors = diagnostics
    .filter(Diagnostics.isProblem)
    .filter((diagnostic) => diagnostic.severity === 'error')
    .map((diagnostic) => new Diagnostics.Error(diagnostic))

  return new AggregateError(errors, `Build failed with ${errors.length} ${errors.length === 1 ? 'error' : 'errors'}`)
}

export type KubbOptions = {
  /**
   * Receives Kubb lifecycle hooks for the run.
   */
  hooks?: Hookable<KubbHooks>
  /**
   * Stops the build at the next safe checkpoint.
   */
  signal?: AbortSignal
  /**
   * How Kubb fetches a git `input`. Unset, it uses your own git credentials and reaches any host.
   */
  git?: GitInputOptions
  /**
   * The run that receives the events, from {@link createRun}. The host that made it reads `run.events` and closes it.
   */
  run?: Run
}

export type GenerateConfigsOptions = Pick<KubbOptions, 'hooks' | 'signal' | 'git' | 'run'> &
  Omit<GenerateOptions, 'throwOnError'> & {
    /**
     * Index of the one config to build. It is still compared with the others, but never empties the directory they share.
     */
    only?: number
  }

/**
 * What {@link Kubb.generate} returns: one result per config in a `for await` loop, plus the events of the run.
 */
export type GenerateRun = AsyncGenerator<ConfigGenerateResult, void, void> & Pick<Run, 'events' | 'cancel'>

export type ConfigGenerateResult = GenerateResult & {
  kubb: Kubb
  /**
   * What the build threw outside its own diagnostics. `diagnostics` holds it too.
   */
  error?: unknown
}

/**
 * Host hooks for a single {@link Kubb#generate} call. All optional. Progress narration rides the
 * `kubb:*` lifecycle hooks on `.hooks`, so hosts subscribe there rather than pass a callback.
 */
export type GenerateOptions = {
  /**
   * Replaces the output passes that run after an error-free build. The default,
   * {@link runOutputPasses}, formats, lints and runs `output.postGenerate` over the generated
   * output and returns the diagnostics they emitted.
   */
  processOutput?: (context: RunOutputPassesOptions) => Promise<Array<Diagnostic>>
  /**
   * Runs `output.format` and `output.lint` even when the build left every file as it was.
   */
  force?: boolean
  /**
   * Set to `false` to generate without reading or writing `kubb-lock.json`.
   *
   * @default true
   */
  lockfile?: boolean
  /**
   * Set to `false` to get a failed run back as a result with `success: false`, instead of a thrown error.
   *
   * @default true
   */
  throwOnError?: boolean
}

/**
 * What a {@link Kubb#generate} call produced, for the host to map onto its own result shape.
 */
export type GenerateResult = {
  /**
   * `true` when the build and every output pass completed without an error-level diagnostic.
   */
  success: boolean
  /**
   * All files generated during the build. Each carries its printed `text` when `output.write` is `false`.
   */
  files: Array<GeneratedFile>
  /**
   * Build diagnostics plus any collected from the output passes.
   */
  diagnostics: Array<Diagnostic>
  /**
   * The parsed spec the build generated from, `null` when the build failed before parsing.
   */
  input: InputNode | null
  /**
   * The source document the adapter parsed `input` from, such as the bundled OpenAPI document, or `null` without one.
   */
  document: unknown
  /**
   * The files and URLs the adapter read for this build's spec, such as the ones external `$ref`s point at.
   * `undefined` when the adapter does not track them or nothing was parsed.
   */
  sources?: Array<string>
}

type BuildResult = Omit<GenerateResult, 'success'>

/**
 * Kubb code-generation instance bound to a single config entry. Resolves the user
 * config in the constructor, so `config` is available right away, and shares `hooks` across
 * runs. `generate()` is the one way to run it.
 *
 * `createKubb` takes a plain config object (the shape `defineConfig` produces),
 * not a fluent builder.
 *
 * Attach hook listeners to `.hooks` before calling `generate()`.
 *
 * @example
 * ```ts
 * const kubb = createKubb(userConfig)
 * kubb.hooks.hook('kubb:plugin:end', ({ plugin, duration }) => console.log(plugin.name, duration))
 * const { files } = await kubb.generate()
 * ```
 */
export class Kubb {
  readonly hooks: Hookable<KubbHooks>
  readonly config: Config
  #lockfile: Lockfile | null = null
  #cleanPaths: Array<string> = []
  readonly #signal: AbortSignal
  #sharedSchemas: SharedSchemas | undefined
  readonly #git: GitInputOptions | undefined
  readonly #run: Run

  constructor(userConfig: UserConfig, options: KubbOptions = {}) {
    this.config = resolveConfig(userConfig)
    this.hooks = options.hooks ?? new Hookable<KubbHooks>()
    this.#run = options.run ?? createClosedRun()
    this.#signal = AbortSignal.any([options.signal, options.run?.signal].filter((signal) => signal !== undefined))
    this.#git = options.git
  }

  /**
   * Whether a build of `userConfig` would leave the output as it is: its inputs match what
   * `kubb-lock.json` recorded, and every generated file still holds its recorded output. `false`
   * whenever that cannot be told, such as for a URL input.
   *
   * @example
   * ```ts
   * if (!(await Kubb.isUpToDate(config))) await createKubb(config).generate()
   * ```
   */
  static async isUpToDate(userConfig: UserConfig): Promise<boolean> {
    const config = resolveConfig(userConfig)
    if (findConfigError(config)) return false
    // `postGenerate` commands can do anything, so a run that skips them is not the same run.
    if (config.output.write === false || config.output.postGenerate?.length) return false

    const lockfile = await createLockfile({ root: config.root })
    if (!(await satisfiesLockfile({ config, lockfile }))) return false

    return lockfile.verify({ cleanDir: config.output.clean ? getOutputDir(config) : undefined })
  }

  /**
   * Generates every config of a `defineConfig([...])` array in order and yields each result as its config finishes, so
   * memory holds one config at a time. A config that fails does not stop the others. Only a canceled run or an aborted
   * `signal` rejects. `events` on the result reports the run as it goes, and `cancel()` stops it.
   *
   * @example
   * ```ts
   * for await (const { success } of Kubb.generate(configs)) if (!success) process.exitCode = 1
   * ```
   *
   * @example Read the events of the run
   * ```ts
   * const run = Kubb.generate(configs)
   * const reading = report(run.events)
   * for await (const { success } of run) if (!success) process.exitCode = 1
   * await reading
   * ```
   */
  static generate(configs: Array<UserConfig>, { run, ...options }: GenerateConfigsOptions = {}): GenerateRun {
    if (run) return toGenerateRun({ run, results: Kubb.#generateConfigs(configs, { ...options, run }) })

    const ownRun = createRun()
    const results = Kubb.#generateConfigs(configs, { ...options, run: ownRun })
    return toGenerateRun({ run: ownRun, results: closeAfter({ run: ownRun, results }) })
  }

  static async *#generateConfigs(
    configs: Array<UserConfig>,
    { hooks = new Hookable<KubbHooks>(), signal, git, run, only, processOutput, force, lockfile }: GenerateConfigsOptions & { run: Run },
  ): AsyncGenerator<ConfigGenerateResult, void, void> {
    const sharedByConfig = await detectSharedSchemas({ configs, hooks, run, git })
    for (const index of only === undefined ? configs.keys() : [only]) {
      const kubb = new Kubb(configs[index]!, { hooks, signal, git, run })
      const detected = sharedByConfig[index]
      // A config built on its own must not empty the directory the others share.
      kubb.#sharedSchemas = only === undefined ? detected : detected && { ...detected, clean: false }
      try {
        yield { ...(await kubb.generate({ processOutput, force, lockfile, throwOnError: false })), kubb }
      } catch (error) {
        if (signal?.aborted || run.signal.aborted) throw error
        yield { success: false, files: [], diagnostics: [Diagnostics.from(error)], input: null, document: null, kubb, error }
      }
    }
  }

  async #setup({ lockfile: usesLockfile }: Pick<GenerateOptions, 'lockfile'>): Promise<Driver> {
    const signal = this.#signal
    signal.throwIfAborted()
    const config = this.config
    const lockfile = await openLockfile({ config, enabled: usesLockfile })

    const cleanPaths = resolveCleanPaths({ config, cleanShared: Boolean(this.#sharedSchemas?.clean) })

    // The driver empties `cleanPaths` after the plugins run, right before it writes. A parse or plugin setup
    // failure leaves the previous output in place; a plugin error while generating still empties and writes.
    const driver = new Driver(config, {
      hooks: this.hooks,
      lockfile,
      signal,
      cleanPaths,
      sharedSchemas: this.#sharedSchemas,
      git: this.#git,
      run: this.#run,
    })
    await driver.setup()

    this.#lockfile = lockfile ?? null
    this.#cleanPaths = cleanPaths

    return driver
  }

  // Sets up a driver, runs it, and releases it. An error becomes a diagnostic, so the summary still gets a failed
  // `kubb:generation:end` for this config.
  async #build({ lockfile }: Pick<GenerateOptions, 'lockfile'>): Promise<BuildResult> {
    try {
      using driver = await this.#setup({ lockfile })

      return await this.#drive(driver)
    } catch (caughtError) {
      if (this.#signal.aborted) throw caughtError

      return toFailedBuild(caughtError)
    }
  }

  async #drive(driver: Driver): Promise<BuildResult> {
    this.#signal.throwIfAborted()
    const { diagnostics, files } = await driver.run()
    const input = driver.input

    return { diagnostics, files, input: input?.node ?? null, document: input?.document ?? null, sources: input?.sources }
  }

  /**
   * Runs one build and its output passes, and fires the `kubb:generation:*` hooks around them.
   * A failed run throws one `AggregateError`, whose `errors` hold a {@link Diagnostics.Error} per
   * error diagnostic. Set `throwOnError` to `false` to read the failure from the result instead,
   * as `success: false` with its `diagnostics`.
   *
   * @example
   * ```ts
   * const { files } = await createKubb(config).generate()
   * ```
   *
   * @example Read a failure instead of catching it
   * ```ts
   * const result = await createKubb(config, { hooks }).generate({ throwOnError: false })
   * if (!result.success) process.exitCode = 1
   * ```
   */
  async generate({ throwOnError = true, ...options }: GenerateOptions = {}): Promise<GenerateResult> {
    const result = await this.#generate(options)
    if (throwOnError && !result.success) throw toBuildError(result.diagnostics)

    return result
  }

  async #generate(options: Omit<GenerateOptions, 'throwOnError'>): Promise<GenerateResult> {
    const signal = this.#signal
    signal.throwIfAborted()
    const { hooks, config } = this
    const hrStart = process.hrtime()

    // Checked before `kubb:generation:start`, since its listeners, such as the CLI summary, read `output.path`.
    const error = findConfigError(config)
    if (error) {
      const { diagnostic } = error
      await Diagnostics.emit(hooks, diagnostic)
      await Diagnostics.emit(this.#run, diagnostic)
      return { success: false, files: [], diagnostics: [diagnostic], input: null, document: null }
    }

    await hooks.callHook('kubb:generation:start', { config })
    this.#run.emit(
      { type: 'kubb:start', data: { command: 'generate', name: config.name, plugins: config.plugins.length, kubbVersion, capabilities: [], protocol: 1 } },
      config,
    )
    const startedAt = Date.now()
    // Serialized before the build, so the text equals what `isUpToDate` serializes on the next run.
    const configText = serializeConfig(config)

    const { files, diagnostics, input, document, sources } = await this.#build({ lockfile: options.lockfile })
    signal.throwIfAborted()

    await this.#emitProblems(diagnostics)

    if (Diagnostics.hasError(diagnostics)) {
      await this.#end({ config, files, diagnostics, filesCreated: files.length, status: 'failed', hrStart })
      return { success: false, files, diagnostics, input, document, sources }
    }

    const inputs = await this.#hashInputs({ configText, since: startedAt, sources })
    const outputDiagnostics = await this.#processOutput({ config: this.#passesConfig({ inputs, force: options.force }), processOutput: options.processOutput })

    const finalDiagnostics = [...diagnostics, ...outputDiagnostics]
    const failed = Diagnostics.hasError(outputDiagnostics)

    // The formatter and linter have had their turn, so what sits on disk now is what the next run
    // has to recognize as unchanged. Only record it when they finished: a pass that failed halfway
    // leaves files Kubb has to stay free to regenerate.
    if (!failed) await this.#lockfile?.write({ name: lockfileKey(config), inputs, cleaned: this.#cleanPaths })

    await this.#end({
      config,
      files,
      diagnostics: finalDiagnostics,
      filesCreated: files.length,
      status: failed ? 'failed' : 'success',
      hrStart,
    })

    return { success: !failed, files, diagnostics: finalDiagnostics, input, document, sources }
  }

  // Surface every problem on the hooks. `performance` diagnostics feed the summary, not the
  // log, so they are skipped.
  async #emitProblems(diagnostics: Array<Diagnostic>): Promise<void> {
    const problems = diagnostics.filter(Diagnostics.isProblem)
    // Read once, and only when a problem points into it.
    const spec = problems.some(({ location }) => location) ? await readSpec(this.config) : undefined
    for (const diagnostic of problems) {
      await Diagnostics.emit(this.hooks, diagnostic)
      await Diagnostics.emit(this.#run, diagnostic, { position: locate({ spec, diagnostic }) })
      await nextTurn()
    }
  }

  // A run that writes nothing leaves `output.path` as an earlier run left it, so the passes would format stale files.
  async #processOutput({
    config,
    processOutput = runOutputPasses,
  }: {
    config: Config
    processOutput?: GenerateOptions['processOutput']
  }): Promise<Array<Diagnostic>> {
    const { hooks } = this
    if (this.config.output.write === false) return reportSkippedPasses({ config: this.config, hooks, run: this.#run })
    return processOutput({ config, outputPath: getOutputDir(this.config), hooks, run: this.#run, signal: this.#signal })
  }

  // `null` without a lockfile to record the inputs in, or when they cannot be compared.
  async #hashInputs({
    configText,
    since,
    sources,
  }: {
    configText: string | null
    since: number
    sources: Array<string> | undefined
  }): Promise<LockfileInputs | null> {
    const { config } = this
    const recorded = readSources({ ...config, sources })
    if (!this.#lockfile || !configText || !recorded) return null

    return hashInputs({ root: config.root, configText, sources: recorded, tools: outputToolPackages(config.output), since })
  }

  // Drops the formatter and linter when the inputs and every file are unchanged.
  #passesConfig({ inputs, force }: { inputs: LockfileInputs | null; force?: boolean }): Config {
    const { config } = this
    const lockfile = this.#lockfile
    if (force || !inputs || !lockfile?.unchanged || inputs.hash !== lockfile.inputs(lockfileKey(config))?.hash) return config

    return { ...config, output: { ...config.output, format: false, lint: false } }
  }

  /** Ends a run: `kubb:generation:end`, then the totals on `kubb:generation:summary`. */
  async #end(ctx: Required<KubbGenerationEndContext>): Promise<void> {
    await this.hooks.callHook('kubb:generation:end', ctx)
    const { errors, warnings } = Diagnostics.count(ctx.diagnostics)
    const summary = {
      duration: Math.round(getElapsedMs(ctx.hrStart)),
      fileCount: ctx.filesCreated,
      failedPlugins: Diagnostics.failedPlugins(ctx.diagnostics).length,
      status: ctx.status,
      errors,
      warnings,
    }
    await this.hooks.callHook('kubb:generation:summary', summary)
    this.#run.emit({ type: 'kubb:result', data: summary })
  }
}

/**
 * Constructs a {@link Kubb} build orchestrator from a user config. Equivalent
 * to `new Kubb(userConfig, options)` and the canonical public entry point.
 *
 * @example
 * ```ts
 * import { createKubb } from '@kubb/core'
 * import { adapterOas } from '@kubb/adapter-oas'
 * import { pluginTs } from '@kubb/plugin-ts'
 *
 * const kubb = createKubb({
 *   input: './petStore.yaml',
 *   output: { path: './src/gen' },
 *   adapter: adapterOas(),
 *   plugins: [pluginTs()],
 * })
 *
 * await kubb.generate()
 * ```
 */
export function createKubb(userConfig: UserConfig, options: KubbOptions = {}): Kubb {
  return new Kubb(userConfig, options)
}
