import { relative, resolve } from 'node:path'
import { formatters, getElapsedMs, isPathInside, linters, toPosixPath } from '@internals/utils'
import type { FileNode, InputNode } from '@kubb/ast'
import { host } from './host.ts'
import { type Diagnostic, type DiagnosticError, Diagnostics } from './diagnostics.ts'
import { type Storage, writesToDisk } from './createStorage.ts'
import { detectSharedSchemas, type ParsedSpec, type SharedSchemas } from './detectSharedSchemas.ts'
import { serializeConfig, hashInputs, type LockfileInputs } from './lockfileInputs.ts'
import { Driver } from './driver.ts'
import { createLockfile, type Lockfile } from './lockfile.ts'
import { fsStorage } from './storages/fsStorage.ts'
import type { BuildOutput, Config, KubbGenerationEndContext, KubbHooks, UserConfig } from './types.ts'
import { Hookable } from './hookable.ts'
import { runOutputPasses, type RunOutputPassesOptions } from './output/runOutputPasses.ts'
import { getOutputDir, getSharedDir } from './outputPaths.ts'

function resolveConfig(userConfig: UserConfig): Config {
  return {
    ...userConfig,
    root: userConfig.root || host.cwd(),
    parsers: userConfig.parsers ?? [],
    output: {
      format: false,
      lint: false,
      defaultBanner: 'simple',
      ...userConfig.output,
    },
    storage: userConfig.storage ?? fsStorage(),
    reporters: userConfig.reporters ?? [],
    plugins: userConfig.plugins ?? [],
  }
}

// The problem with config fields a JavaScript config can get wrong without a type error, or `undefined`.
function configProblem(config: Pick<Config, 'output'>): string | undefined {
  if (typeof config.output.path !== 'string' || config.output.path === '') return '`output.path` is required: set it to the folder to generate into.'
  const tools = [
    ['output.format', config.output.format, Object.keys(formatters)],
    ['output.lint', config.output.lint, Object.keys(linters)],
  ] as const
  for (const [option, value, known] of tools) {
    // Any falsy value turns the pass off, as `runOutputPasses` reads it.
    if (!value || value === 'auto' || known.includes(value)) continue
    return `\`${option}\` is "${String(value)}", which is not a known tool. Use 'auto', false, or one of: ${known.join(', ')}.`
  }
  return undefined
}

function invalidConfigError(message: string): DiagnosticError {
  return new Diagnostics.Error({
    code: Diagnostics.code.invalidConfig,
    severity: 'error',
    message,
    help: "Set `output.path` to the folder to generate into, and `output.format` and `output.lint` to `'auto'`, `false`, or a listed tool.",
    location: { kind: 'config' },
  })
}

/**
 * Throws `KUBB_INVALID_CONFIG` for a config without `output.path`, or with an unknown `output.format` or `output.lint` tool.
 */
export function assertValidConfig(config: Pick<Config, 'output'>): void {
  const problem = configProblem(config)
  if (problem) throw invalidConfigError(problem)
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

  return (await hashInputs({ root: config.root, configText, sources: recorded.sources }))?.hash === recorded.hash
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
    message: `Skipped ${skipped.join(', ')} because storage "${config.storage.name}" does not write to disk.`,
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
   * The only folders a `$ref` in the input may read local files from. Unset, a `$ref` reads any file.
   */
  fileRefs?: Array<string>
  /**
   * The `fetch` the adapter reads a URL input and every `$ref` URL with, such as a public-only one
   * for a spec the host does not trust. Unset, the adapter uses the global `fetch`.
   */
  fetch?: typeof fetch
}

/**
 * @deprecated Use `KubbOptions` instead. Removed in Kubb v6.
 */
export type CreateKubbOptions = KubbOptions

export type GenerateConfigsOptions = Pick<KubbOptions, 'hooks' | 'signal' | 'fileRefs' | 'fetch'> &
  GenerateOptions & {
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
   * All files generated during the build.
   */
  files: Array<FileNode>
  /**
   * Build diagnostics plus any collected from the output passes.
   */
  diagnostics: Array<Diagnostic>
  /**
   * The parsed spec the build generated from, `null` when the build failed before parsing.
   */
  input: InputNode | null
}

/**
 * Kubb code-generation instance bound to a single config entry. Resolves the user
 * config in the constructor, so `config` is available right away, and shares `hooks` and
 * `storage` across builds. `driver` exists from `setup()` until the build ends: every build
 * disposes it, so read the result of `build()` or `safeBuild()` instead.
 *
 * `createKubb` takes a plain config object (the shape `defineConfig` produces),
 * not a fluent builder.
 *
 * Attach hook listeners to `.hooks` before calling `setup()` or `build()`.
 *
 * @example
 * ```ts
 * const kubb = createKubb(userConfig)
 * kubb.hooks.hook('kubb:plugin:end', ({ plugin, duration }) => console.log(plugin.name, duration))
 * const { files, diagnostics } = await kubb.safeBuild()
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
  // The spec detection parsed, handed to the next driver only. A later build parses again.
  #parsed: ParsedSpec | undefined
  // When the current driver's spec was read, if that was before this build started.
  #inputReadAt: number | undefined
  readonly #fileRefs: Array<string> | undefined
  readonly #fetch: typeof fetch | undefined

  constructor(userConfig: UserConfig, options: KubbOptions = {}) {
    this.config = resolveConfig(userConfig)
    this.hooks = options.hooks ?? new Hookable<KubbHooks>()
    this.#signal = options.signal
    this.#fileRefs = options.fileRefs
    this.#fetch = options.fetch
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
    if (configProblem(config)) return false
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
    { hooks = new Hookable<KubbHooks>(), signal, fileRefs, fetch, only, processOutput, force, lockfile }: GenerateConfigsOptions = {},
  ): AsyncGenerator<ConfigGenerateResult, void, void> {
    const sharedByConfig = await detectSharedSchemas({ configs, hooks, fileRefs, fetch })
    // Each build takes its own parsed spec, and `only` drops the specs of the other configs right away.
    const parsedByConfig = sharedByConfig.map((entry, index) => (only === undefined || index === only ? entry?.parsed : undefined))
    for (const entry of sharedByConfig) delete entry?.parsed
    for (const index of only === undefined ? configs.keys() : [only]) {
      const kubb = new Kubb(configs[index]!, { hooks, signal, fileRefs, fetch })
      const detected = sharedByConfig[index]
      // A config built on its own must not empty the directory the others share.
      kubb.#sharedSchemas = only === undefined ? detected : detected && { ...detected, clean: false }
      kubb.#parsed = parsedByConfig[index]
      parsedByConfig[index] = undefined
      try {
        yield { ...(await kubb.generate({ processOutput, force, lockfile })), kubb }
      } catch (error) {
        if (signal?.aborted) throw error
        yield { success: false, files: [], diagnostics: [Diagnostics.from(error)], input: null, kubb, error }
      }
    }
  }

  get storage(): Storage {
    return this.config.storage
  }

  get driver(): Driver {
    if (!this.#driver)
      throw new Diagnostics.Error({ code: Diagnostics.code.internalError, severity: 'error', message: '[kubb] setup() must be called before accessing driver' })
    return this.#driver
  }

  /**
   * Initializes the driver and storage. `build()` calls this automatically. `lockfile: false` leaves `kubb-lock.json` unread.
   */
  async setup({ lockfile: usesLockfile }: Pick<GenerateOptions, 'lockfile'> = {}): Promise<void> {
    const signal = this.#signal
    signal?.throwIfAborted()
    // A second setup replaces the driver, so the old one's plugin listeners must go first.
    this.dispose()
    const config = this.config
    assertValidConfig(config)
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
      parsed: this.#parsed,
      fileRefs: this.#fileRefs,
      fetch: this.#fetch,
    })
    this.#inputReadAt = this.#parsed?.startedAt
    this.#parsed = undefined
    await driver.setup()

    this.#driver = driver
    this.#lockfile = lockfile ?? null
    this.#cleanPaths = cleanPaths
  }

  /**
   * Runs the full pipeline and throws on any plugin error.
   * Automatically calls `setup()` if needed.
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
   */
  async safeBuild(): Promise<BuildOutput> {
    this.#signal?.throwIfAborted()
    if (!this.#driver) await this.setup()
    using self = this
    const driver = self.driver
    const storage = self.storage
    const { diagnostics } = await driver.run()

    return { diagnostics, files: driver.fileManager.files, driver, storage, input: driver.inputNode, sources: driver.inputSources }
  }

  // Runs setup and then `kubb:setup:end` even when setup failed, so a listener that opened a phase on
  // start can close it. Returns every error, so a listener's failure never hides the setup's.
  async #setupPhase({ lockfile }: { lockfile?: boolean }): Promise<Array<unknown>> {
    const failures: Array<unknown> = []
    await this.setup({ lockfile }).catch((error: unknown) => void failures.push(error))
    await Promise.resolve(this.hooks.callHook('kubb:setup:end')).catch((error: unknown) => void failures.push(error))
    return failures
  }

  /**
   * Run one build and its output passes end to end, emitting the surrounding `kubb:generation:*`
   * hooks. Never throws on a build error: the outcome comes back in {@link GenerateResult} so the
   * host decides how failures surface. Telemetry and progress narration stay with the host, which
   * reads the result and subscribes to the `kubb:*` hooks.
   *
   * @example
   * ```ts
   * const result = await createKubb(config, { hooks }).generate()
   * if (!result.success) process.exitCode = 1
   * ```
   */
  async generate(options: GenerateOptions = {}): Promise<GenerateResult> {
    const signal = this.#signal
    signal?.throwIfAborted()
    const { hooks, config } = this
    const hrStart = process.hrtime()

    // Checked before `kubb:generation:start`, since its listeners, such as the CLI reporter, read `output.path`.
    const problem = configProblem(config)
    if (problem) {
      const { diagnostic } = invalidConfigError(problem)
      await Diagnostics.emit(hooks, diagnostic)
      return { success: false, files: [], diagnostics: [diagnostic], input: null }
    }

    await hooks.callHook('kubb:generation:start', { config })
    const startedAt = Date.now()
    // Serialized before the build, so the text equals what `isUpToDate` serializes on the next run.
    const configText = serializeConfig(config)

    const { files, diagnostics, input, sources } = await this.#setupAndBuild({ lockfile: options.lockfile })
    const storage = this.storage
    signal?.throwIfAborted()

    await this.#emitProblems(diagnostics)

    if (Diagnostics.hasError(diagnostics)) {
      await this.#end({ config, storage, diagnostics, filesCreated: files.length, status: 'failed', hrStart })
      return { success: false, files, diagnostics, input }
    }

    const inputs = await this.#hashInputs({ configText, since: this.#inputReadAt ?? startedAt, sources })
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
      diagnostics: finalDiagnostics,
      filesCreated: files.length,
      status: failed ? 'failed' : 'success',
      hrStart,
    })

    return { success: !failed, files, diagnostics: finalDiagnostics, input }
  }

  // Surface every problem on the hooks. `performance` diagnostics feed the summary, not the
  // log, so they are skipped.
  async #emitProblems(diagnostics: Array<Diagnostic>): Promise<void> {
    for (const diagnostic of diagnostics) {
      if (Diagnostics.isProblem(diagnostic)) await Diagnostics.emit(this.hooks, diagnostic)
    }
  }

  // A setup failure, such as an invalid plugin entry, becomes a diagnostic like any build
  // problem, so reporters still get a failed `kubb:generation:end` for this config.
  async #setupAndBuild({ lockfile }: Pick<GenerateOptions, 'lockfile'>): Promise<Pick<BuildOutput, 'files' | 'diagnostics' | 'input' | 'sources'>> {
    const signal = this.#signal
    try {
      await this.hooks.callHook('kubb:setup:start')
      const failures = await this.#setupPhase({ lockfile })
      if (failures.length && signal?.aborted) throw failures[0]
      if (failures.length) return { files: [], diagnostics: failures.map((failure) => Diagnostics.from(failure)), input: null }
      return await this.safeBuild()
    } catch (caughtError) {
      if (signal?.aborted) throw caughtError
      return { files: [], diagnostics: [Diagnostics.from(caughtError)], input: null }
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

    return hashInputs({ root: config.root, configText, sources: recorded, since })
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
    await this.hooks.callHook('kubb:generation:summary', {
      duration: Math.round(getElapsedMs(ctx.hrStart)),
      fileCount: ctx.filesCreated,
      failedPlugins: Diagnostics.failedPlugins(ctx.diagnostics).length,
      status: ctx.status,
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
 * await kubb.build()
 * ```
 */
export function createKubb(userConfig: UserConfig, options: KubbOptions = {}): Kubb {
  return new Kubb(userConfig, options)
}
