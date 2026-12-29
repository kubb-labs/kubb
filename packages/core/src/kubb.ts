import { relative, resolve } from 'node:path'
import { configProblem, getElapsedMs, INVALID_CONFIG_HELP, isPathInside, toPosixPath, writesToDisk } from '@internals/utils'
import type { FileNode, InputNode } from '@kubb/ast'
import { host } from './host.ts'
import { parsersExtension } from './deprecated.ts'
import { type Diagnostic, type DiagnosticError, Diagnostics } from './diagnostics.ts'
import type { Storage } from './storage.ts'
import { detectSharedSchemas, type SharedSchemas } from './detectSharedSchemas.ts'
import { serializeConfig, hashInputs, outputToolPackages, type LockfileInputs } from './lockfileInputs.ts'
import { Driver } from './driver.ts'
import { createLockfile, type Lockfile } from './lockfile.ts'
import { fsStorage } from './storages/fsStorage.ts'
import { memoryStorage } from './storages/memoryStorage.ts'
import type { BuildOutput, Config, GeneratedFile, KubbGenerationEndContext, KubbHooks, UserConfig } from './types.ts'
import type { Harness } from './harness/harness.ts'
import { Hookable } from './hookable.ts'
import { runOutputPasses, type RunOutputPassesOptions } from './output/runOutputPasses.ts'
import { getOutputDir, getSharedDir } from './outputPaths.ts'

function withParsersExtension({ output, parsers }: UserConfig): UserConfig['output'] {
  const extension = output?.extension ?? parsersExtension(parsers)
  return extension ? { ...output, extension } : output
}

function resolveConfig(userConfig: UserConfig): Config {
  return {
    ...userConfig,
    root: userConfig.root || host.cwd(),
    output: {
      format: false,
      lint: false,
      defaultBanner: 'simple',
      // A deprecated `parsers` entry still carries its `extension`. `output.extension` wins.
      ...withParsersExtension(userConfig),
    },
    // `output.write: false` is how Kubb v6 keeps a build in memory, so it wins over the deprecated `storage`.
    storage: userConfig.output?.write === false ? memoryStorage() : (userConfig.storage ?? fsStorage()),
    plugins: userConfig.plugins ?? [],
  }
}

// The first problem that stops `config` from building.
function findConfigError(config: Config): DiagnosticError | undefined {
  const problem = configProblem(config.output)
  return problem ? invalidConfigError(problem) : undefined
}

function toBuildError(diagnostics: Array<Diagnostic>): AggregateError {
  const errors = diagnostics
    .filter(Diagnostics.isProblem)
    .filter((diagnostic) => diagnostic.severity === 'error')
    .map((diagnostic) => new Diagnostics.Error(diagnostic))

  return new AggregateError(errors, `Build failed with ${errors.length} ${errors.length === 1 ? 'error' : 'errors'}`)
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

// `undefined` for a run without `kubb-lock.json`, or a storage that writes no output directory.
async function openLockfile({ config, enabled = true }: { config: Config; enabled?: boolean }): Promise<Lockfile | undefined> {
  if (!enabled || !writesToDisk(config.storage)) return undefined

  return createLockfile({ storage: config.storage, root: config.root })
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
export function hasOutputPasses({ output, storage }: Pick<Config, 'output' | 'storage'>): boolean {
  return writesToDisk(storage) && Boolean(output.format || output.lint || output.postGenerate?.length)
}

/**
 * Warns when output passes are configured but skipped because the storage does not write `output.path`.
 */
async function reportSkippedPasses({ config, hooks }: { config: Config; hooks: Hookable<KubbHooks> }): Promise<Array<Diagnostic>> {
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
    message:
      config.output.write === false
        ? `Skipped ${skipped.join(', ')} because \`output.write\` is \`false\`, so no file is on disk.`
        : `Skipped ${skipped.join(', ')} because storage "${config.storage.name}" does not write to disk.`,
    location: { kind: 'config' },
  }
  await Diagnostics.emit(hooks, diagnostic)
  return [diagnostic]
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
   * What the input may make Kubb read. It wins over the config's `security`. Unset, a config without `security` reads any file and host.
   */
  harness?: Harness
}

/**
 * @deprecated Use `KubbOptions` instead. Removed in Kubb v6.
 */
export type CreateKubbOptions = KubbOptions

export type GenerateConfigsOptions = Pick<KubbOptions, 'hooks' | 'signal' | 'harness'> &
  Omit<GenerateOptions, 'throwOnError'> & {
    /**
     * Index of the one config to build. It is still compared with the others, but never empties the directory they share.
     */
    only?: number
  }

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
   * Set to `true` to get a failed run as one thrown `AggregateError`, instead of a result with `success: false`.
   * Kubb v6 throws by default, so pass `false` to keep reading the result there.
   *
   * @default false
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
   * All files generated during the build, each with its printed `text` when `output.write` is `false`.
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
  /** The source document the adapter parsed `input` from, such as the bundled OpenAPI document, or `null` without one. */
  document: unknown
  /**
   * The files and URLs the adapter read for this build's spec, such as the ones external `$ref`s point at.
   * `undefined` when the adapter does not track them or nothing was parsed.
   */
  sources?: Array<string>
}

/**
 * Kubb code-generation instance bound to a single config entry. Resolves the user
 * config in the constructor, so `config` is available right away, and shares `hooks` across builds.
 * Every build sets up its own driver and disposes it, so read the result of `generate()`.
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
 * const { files, diagnostics } = await kubb.generate()
 * ```
 */
export class Kubb {
  readonly hooks: Hookable<KubbHooks>
  readonly config: Config
  #driver: Driver | null = null
  #lockfile: Lockfile | null = null
  #cleanPaths: Array<string> = []
  readonly #signal: AbortSignal | undefined
  #sharedSchemas: SharedSchemas | undefined
  readonly #harness: Harness | undefined

  constructor(userConfig: UserConfig, options: KubbOptions = {}) {
    this.config = resolveConfig(userConfig)
    this.hooks = options.hooks ?? new Hookable<KubbHooks>()
    this.#signal = options.signal
    this.#harness = options.harness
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
    if (!writesToDisk(config.storage) || config.output.postGenerate?.length) return false

    const lockfile = await createLockfile({ storage: config.storage, root: config.root })
    if (!(await satisfiesLockfile({ config, lockfile }))) return false

    return lockfile.verify({ cleanDir: config.output.clean ? getOutputDir(config) : undefined })
  }

  /**
   * Generates every config of a `defineConfig([...])` array in order and yields each result as its config finishes, so
   * memory holds one config at a time. A config that fails does not stop the others. Only an aborted `signal` rejects.
   */
  static async *generate(
    configs: Array<UserConfig>,
    { hooks = new Hookable<KubbHooks>(), signal, harness, only, processOutput, force, lockfile }: GenerateConfigsOptions = {},
  ): AsyncGenerator<ConfigGenerateResult, void, void> {
    const sharedByConfig = await detectSharedSchemas({ configs, hooks, harness })
    for (const index of only === undefined ? configs.keys() : [only]) {
      const kubb = new Kubb(configs[index]!, { hooks, signal, harness })
      const detected = sharedByConfig[index]
      // A config built on its own must not empty the directory the others share.
      kubb.#sharedSchemas = only === undefined ? detected : detected && { ...detected, clean: false }
      try {
        yield { ...(await kubb.generate({ processOutput, force, lockfile })), kubb }
      } catch (error) {
        if (signal?.aborted) throw error
        yield { success: false, files: [], diagnostics: [Diagnostics.from(error)], input: null, document: null, kubb, error }
      }
    }
  }

  /**
   * @deprecated Read `files` from the result of `generate()`, with `output.write: false` for their `text`. Removed in Kubb v6.
   */
  get storage(): Storage {
    return this.config.storage
  }

  /**
   * @deprecated Read the result of `generate()` instead. Removed in Kubb v6.
   */
  get driver(): Driver {
    if (!this.#driver)
      throw new Diagnostics.Error({ code: Diagnostics.code.internalError, severity: 'error', message: '[kubb] setup() must be called before accessing driver' })
    return this.#driver
  }

  /**
   * Initializes the driver and storage. `build()` calls this automatically. `lockfile: false` leaves `kubb-lock.json` unread.
   *
   * @deprecated `generate()` sets up the build itself. Removed in Kubb v6.
   */
  async setup({ lockfile: usesLockfile }: Pick<GenerateOptions, 'lockfile'> = {}): Promise<void> {
    const signal = this.#signal
    signal?.throwIfAborted()
    // A second setup replaces the driver, so the old one's plugin listeners must go first.
    this.dispose()
    const config = this.config
    const error = findConfigError(config)
    if (error) throw error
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
      harness: this.#harness,
    })
    await driver.setup()

    this.#driver = driver
    this.#lockfile = lockfile ?? null
    this.#cleanPaths = cleanPaths
  }

  /**
   * Runs the full pipeline and throws on any plugin error.
   * Automatically calls `setup()` if needed.
   *
   * @deprecated Use `generate({ throwOnError: true })`. Removed in Kubb v6.
   */
  async build(): Promise<BuildOutput> {
    const out = await this.safeBuild()
    if (Diagnostics.hasError(out.diagnostics)) {
      const errors = out.diagnostics
        .filter(Diagnostics.isProblem)
        .filter((diagnostic) => diagnostic.severity === 'error')
        .map((diagnostic) => diagnostic.cause ?? new Diagnostics.Error(diagnostic))
      throw new AggregateError(errors, `Build failed with ${errors.length} ${errors.length === 1 ? 'error' : 'errors'}`)
    }
    return out
  }

  /**
   * Runs the full pipeline and captures errors in `BuildOutput` instead of throwing.
   * Automatically calls `setup()` if needed. This is the canonical call: it never throws on
   * plugin errors, so callers stay in control of how failures surface.
   *
   * @deprecated Use `generate()`, with `output.write: false` to keep the output off disk. Removed in Kubb v6.
   */
  async safeBuild(): Promise<BuildOutput> {
    this.#signal?.throwIfAborted()
    if (!this.#driver) await this.setup()
    using self = this
    const driver = self.driver
    const storage = self.storage
    const { diagnostics } = await driver.run()

    return {
      diagnostics,
      files: driver.fileManager.files,
      driver,
      storage,
      input: driver.input?.node ?? null,
      document: driver.input?.document ?? null,
      sources: driver.input?.sources,
    }
  }

  // Runs setup and then `kubb:setup:end` even when setup failed, so a listener that opened a phase on
  // start can close it. Every error becomes a diagnostic, so a listener's failure never hides the
  // setup's, and the summary still gets a failed `kubb:generation:end` for this config.
  async #setupAndBuild({ lockfile }: { lockfile?: boolean }): Promise<Pick<BuildOutput, 'files' | 'diagnostics' | 'input' | 'document' | 'sources'>> {
    const signal = this.#signal
    try {
      await this.hooks.callHook('kubb:setup:start')
      const failures: Array<unknown> = []
      await this.setup({ lockfile }).catch((error: unknown) => void failures.push(error))
      await Promise.resolve(this.hooks.callHook('kubb:setup:end')).catch((error: unknown) => void failures.push(error))
      if (!failures.length) return await this.safeBuild()
      if (signal?.aborted) throw failures[0]
      return { files: [], diagnostics: failures.map((failure) => Diagnostics.from(failure)), input: null, document: null }
    } catch (caughtError) {
      if (signal?.aborted) throw caughtError
      return { files: [], diagnostics: [Diagnostics.from(caughtError)], input: null, document: null }
    }
  }

  /**
   * Runs one build and its output passes, and fires the `kubb:generation:*` hooks around them.
   * A failed run comes back as `success: false` with its `diagnostics`. Set `throwOnError` to `true`
   * to get it as one thrown `AggregateError`, whose `errors` hold a {@link Diagnostics.Error} per
   * error diagnostic. Kubb v6 throws by default.
   *
   * @example
   * ```ts
   * const result = await createKubb(config, { hooks }).generate()
   * if (!result.success) process.exitCode = 1
   * ```
   *
   * @example Throw for a failed run
   * ```ts
   * const { files } = await createKubb(config).generate({ throwOnError: true })
   * ```
   */
  async generate({ throwOnError = false, ...options }: GenerateOptions = {}): Promise<GenerateResult> {
    const result = await this.#generate(options)
    if (throwOnError && !result.success) throw toBuildError(result.diagnostics)

    return result
  }

  async #generate(options: Omit<GenerateOptions, 'throwOnError'>): Promise<GenerateResult> {
    const signal = this.#signal
    signal?.throwIfAborted()
    const { hooks, config } = this
    const hrStart = process.hrtime()

    // Checked before `kubb:generation:start`, since its listeners, such as the CLI summary, read `output.path`.
    const error = findConfigError(config)
    if (error) {
      const { diagnostic } = error
      await Diagnostics.emit(hooks, diagnostic)
      return { success: false, files: [], diagnostics: [diagnostic], input: null, document: null }
    }

    await hooks.callHook('kubb:generation:start', { config })
    const startedAt = Date.now()
    // Serialized before the build, so the text equals what `isUpToDate` serializes on the next run.
    const configText = serializeConfig(config)

    const { files: built, diagnostics, input, document, sources } = await this.#setupAndBuild({ lockfile: options.lockfile })
    const storage = this.config.storage
    signal?.throwIfAborted()
    const files = await this.#withText(built)

    await this.#emitProblems(diagnostics)

    if (Diagnostics.hasError(diagnostics)) {
      await this.#end({ config, storage, files, diagnostics, filesCreated: files.length, status: 'failed', hrStart })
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
      storage,
      files,
      diagnostics: finalDiagnostics,
      filesCreated: files.length,
      status: failed ? 'failed' : 'success',
      hrStart,
    })

    return { success: !failed, files, diagnostics: finalDiagnostics, input, document, sources }
  }

  // With `output.write: false` the printed files sit in the memory storage, so the result carries their text.
  async #withText(files: Array<FileNode>): Promise<Array<GeneratedFile>> {
    const { output, storage } = this.config
    if (output.write !== false) return files

    return Promise.all(files.map(async (file) => ({ ...file, text: (await storage.readItem(file.path)) ?? undefined })))
  }

  // Surface every problem on the hooks. `performance` diagnostics feed the summary, not the
  // log, so they are skipped.
  async #emitProblems(diagnostics: Array<Diagnostic>): Promise<void> {
    for (const diagnostic of diagnostics) {
      if (Diagnostics.isProblem(diagnostic)) await Diagnostics.emit(this.hooks, diagnostic)
    }
  }

  // A memory storage leaves `output.path` as an earlier run left it, so the passes would format stale files.
  async #processOutput({
    config,
    processOutput = runOutputPasses,
  }: {
    config: Config
    processOutput?: GenerateOptions['processOutput']
  }): Promise<Array<Diagnostic>> {
    const { hooks } = this
    if (!writesToDisk(this.config.storage)) return reportSkippedPasses({ config: this.config, hooks })
    return processOutput({ config, outputPath: getOutputDir(this.config), hooks, signal: this.#signal })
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
    await this.hooks.callHook('kubb:generation:summary', {
      duration: Math.round(getElapsedMs(ctx.hrStart)),
      fileCount: ctx.filesCreated,
      failedPlugins: Diagnostics.failedPlugins(ctx.diagnostics).length,
      status: ctx.status,
      errors,
      warnings,
    })
  }

  dispose(): void {
    this.#driver?.dispose()
    // The next build sets up a fresh driver: a released one has no spec and would build nothing.
    this.#driver = null
  }

  [Symbol.dispose](): void {
    this.dispose()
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
