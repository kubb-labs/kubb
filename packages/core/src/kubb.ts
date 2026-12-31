import { resolve } from 'node:path'
import { configProblem, getElapsedMs, getInputPath, isPathInside, nextTurn, positionInSpec, read, relativeStoragePath } from '@internals/utils'
import type { InputNode } from '@kubb/ast'
import type { Adapter } from './plugin/adapter.ts'
import { build, type BuildOptions, createBuildContext } from './generate/build.ts'
import { host } from './generate/host.ts'
import type { DiagnosticPosition } from './diagnostics/format-diagnostic.ts'
import { type Diagnostic, Diagnostics, type ProblemDiagnostic } from './diagnostics/diagnostics.ts'
import { detectSharedSchemas } from './input/detect-shared-schemas.ts'
import type { Config, GeneratedFile, UserConfig } from './config/config.ts'
import type { GitInputOptions } from './input/git-input.ts'
import { getInputKind } from './input/input.ts'
import { runOutputPasses } from './output/run-output-passes.ts'
import { getOutputDir } from './output/output-paths.ts'
import { createRun, type Run, type RunListener, type RunListenerPayloads } from './generate/create-run.ts'
import { eventName } from './generate/events.ts'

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

/**
 * Whether anything runs over the output directory after the files are written. Only then can the
 * bytes on disk stop matching what Kubb wrote.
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
function reportSkippedPasses({ config, run }: { config: Config; run: Run }): Array<Diagnostic> {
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
  Diagnostics.emit(run, diagnostic)

  return [diagnostic]
}

function toBuildError(diagnostics: Array<Diagnostic>): AggregateError {
  const errors = Diagnostics.errors(diagnostics).map((diagnostic) => new Diagnostics.Error(diagnostic))

  return new AggregateError(errors, `Build failed with ${errors.length} ${errors.length === 1 ? 'error' : 'errors'}`)
}

export type KubbOptions = {
  /**
   * Stops the build at the next safe checkpoint.
   */
  signal?: AbortSignal
  /**
   * How Kubb fetches a git `input`. Unset, it uses your own git credentials and reaches any host.
   */
  git?: GitInputOptions
  /**
   * The run that receives the events, from {@link createRun}. The host that made it reads `run.events`, listens with
   * `run.on`, and closes it. Left out, the build makes its own, and `kubb.on` listens to it.
   */
  run?: Run
}

export type GenerateConfigsOptions = Pick<KubbOptions, 'signal' | 'git' | 'run'> & {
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
 * Options for a single {@link Kubb#generate} call. All optional. To follow the build, read the events of its run.
 */
export type GenerateOptions = {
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

/**
 * A Kubb code generator bound to one config entry, as `createKubb` returns it. `config` is the resolved config, and
 * every `generate()` call reports to one run, so add listeners with `on` before the first one.
 *
 * @example
 * ```ts
 * const kubb = createKubb(userConfig)
 * kubb.on('kubb:plugins:done', ({ files }) => console.log(`Writing ${files.length} files`))
 * const { files } = await kubb.generate()
 * ```
 */
class Kubb {
  readonly config: Config
  // Holds the run every build of this instance reports to: `options.run`, or one of its own.
  readonly #options: BuildOptions & { run: Run }

  constructor(userConfig: UserConfig, options: BuildOptions = {}) {
    this.config = resolveConfig(userConfig)
    this.#options = { ...options, run: options.run ?? createRun() }
  }

  /**
   * Listens to a moment of the build, in this process. Same as `run.on`: the build waits for `listener`, and a
   * listener that throws fails the build. Returns a function that removes it.
   *
   * @example
   * ```ts
   * const off = kubb.on('kubb:plugins:done', ({ files }) => console.log(`Writing ${files.length} files`))
   * ```
   */
  on<TType extends keyof RunListenerPayloads>(type: TType, listener: RunListener<TType>): () => void {
    return this.#options.run.on(type, listener)
  }

  /**
   * Runs one build and its output passes, and sends `kubb:run:start` before them and `kubb:run:done` after them.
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
   * const result = await createKubb(config).generate({ throwOnError: false })
   * if (!result.success) process.exitCode = 1
   * ```
   */
  async generate({ throwOnError = true }: GenerateOptions = {}): Promise<GenerateResult> {
    const result = await this.#generate()
    if (throwOnError && !result.success) throw toBuildError(result.diagnostics)

    return result
  }

  // From `kubb:run:start` to `kubb:run:done`: checks the config, builds it, sends its problems, then runs the output
  // passes over what an error-free build wrote.
  async #generate(): Promise<GenerateResult> {
    const { config } = this
    const { run } = this.#options
    const context = createBuildContext(config, this.#options)
    const { signal } = context
    signal.throwIfAborted()
    const hrStart = process.hrtime()

    // Checked before `kubb:run:start`, since its readers, such as the CLI summary, read `output.path`.
    const problem = configProblem(config)
    if (problem) {
      const diagnostic: Diagnostic = { code: Diagnostics.code.invalidConfig, severity: 'error', ...problem, location: { kind: 'config' } }
      Diagnostics.emit(run, diagnostic)
      return { success: false, files: [], diagnostics: [diagnostic], input: null, document: null }
    }

    run.emit({ type: eventName.runStart, data: { name: config.name } }, config)

    const { files, diagnostics, input, document, sources } = await build(context)
    signal.throwIfAborted()

    await this.#emitProblems(diagnostics)

    // A failed build writes nothing new, so the passes would format what an earlier run left.
    const outputDiagnostics = Diagnostics.hasError(diagnostics) ? [] : await this.#processOutput(signal)
    const finalDiagnostics = [...diagnostics, ...outputDiagnostics]
    const success = !Diagnostics.hasError(finalDiagnostics)

    // The totals of the run.
    const { errors, warnings } = Diagnostics.count(finalDiagnostics)
    const totals = { duration: Math.round(getElapsedMs(hrStart)), fileCount: files.length, warnings }
    run.emit(
      { type: eventName.runDone, data: success ? { ...totals, status: 'success' } : { ...totals, status: 'failed', errors } },
      { config, diagnostics: finalDiagnostics },
    )

    return { success, files, diagnostics: finalDiagnostics, input, document, sources }
  }

  // Sends every problem as an event. `performance` diagnostics feed the summary, not the
  // log, so they are skipped.
  async #emitProblems(diagnostics: Array<Diagnostic>): Promise<void> {
    const problems = diagnostics.filter(Diagnostics.isProblem)
    // Read once, and only when a problem points into it and the event is sent.
    const spec = problems.some(({ location }) => location) ? await readSpec(this.config) : undefined
    for (const diagnostic of problems) {
      Diagnostics.emit(this.#options.run, diagnostic, { position: locate({ spec, diagnostic }) })
      await nextTurn()
    }
  }

  // A run that writes nothing leaves `output.path` as an earlier run left it, so the passes would format stale files.
  async #processOutput(signal: AbortSignal): Promise<Array<Diagnostic>> {
    const { config } = this
    const { run } = this.#options
    if (config.output.write === false) return reportSkippedPasses({ config, run })
    return runOutputPasses({ config, outputPath: getOutputDir(config), signal, run })
  }
}

/**
 * Binds a user config to a {@link Kubb} generator. Takes a plain config object (the shape `defineConfig` produces),
 * not a fluent builder.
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
export function createKubb(userConfig: UserConfig, { signal, git, run }: KubbOptions = {}): Kubb {
  return new Kubb(userConfig, { signal, git, run })
}

/**
 * Generates every config of a `defineConfig([...])` array in order and yields each result as its config finishes, so
 * memory holds one config at a time. A config that fails does not stop the others. Only a canceled run or an aborted
 * `signal` rejects. `events` on what it returns reports the run as it goes, and `cancel()` stops it.
 *
 * @example
 * ```ts
 * for await (const { success } of Kubb.generate(configs)) if (!success) process.exitCode = 1
 * ```
 *
 * @example Read the events of the run
 * ```ts
 * const run = Kubb.generate(configs)
 * const reading = report(run.events).catch(console.error)
 * for await (const { success } of run) if (!success) process.exitCode = 1
 * await reading
 * ```
 */
function generateConfigs(configs: Array<UserConfig>, options: GenerateConfigsOptions = {}): GenerateRun {
  const { signal, git, only } = options
  const run = options.run ?? createRun()

  async function* results(): AsyncGenerator<ConfigGenerateResult, void, void> {
    try {
      const sharedByConfig = await detectSharedSchemas({ configs, run, git })
      for (const index of only === undefined ? configs.keys() : [only]) {
        const detected = sharedByConfig[index]
        // A config built on its own must not empty the directory the others share.
        const sharedSchemas = only === undefined ? detected : detected && { ...detected, clean: false }
        const kubb = new Kubb(configs[index]!, { signal, git, run, sharedSchemas })
        try {
          yield { ...(await kubb.generate({ throwOnError: false })), kubb }
        } catch (error) {
          if (signal?.aborted || run.signal.aborted) throw error
          yield { success: false, files: [], diagnostics: [Diagnostics.from(error)], input: null, document: null, kubb, error }
        }
      }
    } finally {
      if (!options.run) run.close()
    }
  }

  return Object.assign(results(), { events: run.events, cancel: (reason?: unknown) => run.cancel(reason) })
}

/**
 * What `@kubb/core` exports as `Kubb`: the type of what {@link createKubb} returns, and `Kubb.generate` for a whole
 * `kubb.config.ts`, see {@link generateConfigs}. The class itself stays internal.
 */
type PublicKubb = Kubb
const PublicKubb = { generate: generateConfigs }

export { PublicKubb as Kubb }
