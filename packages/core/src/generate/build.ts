import { emptyDir, getInputPath, isPathInside, nextTurn, toError } from '@internals/utils'
import { ast, type InputMeta, type InputNode, type OperationNode, type SchemaNode } from '@kubb/ast'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import type { Diagnostic, DiagnosticLocation, ProblemDiagnostic } from '../diagnostics/diagnostics.ts'
import type { KubbPluginSetupContext, Plugin, NormalizedPlugin, TemplateContext } from '../plugin/plugin.ts'
import { type BuildState, registerProvided, setResolver } from '../template/build-state.ts'
import { present, type ProvidedPart, toParts } from '../plugin/plugin-setup.ts'
import { endWalk, startWalk, toTemplateContext, visitNode } from '../template/template-walk.ts'
import { FileManager } from '../output/file-manager.ts'
import { createBarrels } from '../output/barrel.ts'
import * as typescript from '../typescript/index.ts'
import { createMemo, type Memo } from '../run/memo.ts'
import type { SharedSchemas } from '../input/detect-shared-schemas.ts'
import { getInputKind, inputToAdapterSource, parseAdapterSource } from '../input/input.ts'
import type { Config, GeneratedFile } from '../config/config.ts'
import type { Adapter, AdapterSource } from '../plugin/adapter.ts'
import type { GitInputOptions } from '../input/git-input.ts'
import type { Run } from '../run/create-run.ts'
import { eventName, type KubbEventInput } from '../run/events.ts'
import { getOutputDir, getSharedDir } from '../config/output-paths.ts'
import { normalizePluginOptions, pluginNotFoundError, resolvePlugins } from '../plugin/resolve-plugins.ts'

export type BuildOptions = {
  /**
   * Receives the build's events, and holds the listeners the build waits for.
   */
  run?: Run | undefined
  signal?: AbortSignal | undefined
  git?: GitInputOptions | undefined
  /**
   * What `detectSharedSchemas` worked out for this config.
   */
  sharedSchemas?: SharedSchemas | undefined
}

type PluginState = {
  plugin: NormalizedPlugin
  context: TemplateContext
  /**
   * Milliseconds spent in this plugin so far, unrounded.
   */
  elapsedMs: number
  /**
   * What a step of this plugin threw. A failed plugin skips its remaining steps.
   */
  error: Error | undefined
  /**
   * The node a template crashed on, so the diagnostic can name it.
   */
  crashSite: CrashSite | undefined
}

type CrashSite = { label: string; location?: DiagnosticLocation | undefined }

export type BuildResult = {
  files: Array<GeneratedFile>
  diagnostics: Array<Diagnostic>
  input: InputNode | undefined
  document: unknown
  sources?: Array<string> | undefined
}

/**
 * One run of the engine over one config: what it reads and writes, and the passes that do it. It is also the
 * {@link BuildState} the template runtime reads. Make one per run and call `generate`, which releases it at the end.
 */
export class Generation implements BuildState {
  readonly config: Config
  readonly run: Run | undefined
  /**
   * Aborts when the caller's `signal` or the run's does.
   */
  readonly signal: AbortSignal
  readonly git: GitInputOptions | undefined
  readonly sharedSchemas: SharedSchemas | undefined
  readonly adapter: Adapter | undefined
  readonly fileManager = new FileManager()
  readonly #store = new Map<string, unknown>()
  readonly memo: Memo = createMemo(this.#store)
  /**
   * The plugins in the order they run, keyed by name. Empty before `resolve`.
   */
  readonly plugins = new Map<string, NormalizedPlugin>()
  /**
   * The shared folder and its schemas. `undefined` before `resolve`, and without a shared folder.
   */
  shared: BuildState['shared']
  readonly provided: BuildState['provided'] = new Map()
  readonly generatedPaths: BuildState['generatedPaths'] = new Set()
  readonly schemaPaths: BuildState['schemaPaths'] = new Map()
  schemasByName: BuildState['schemasByName']
  /**
   * What the adapter parsed: the `InputNode`, the source document it came from, and the files and URLs that parse
   * read. `undefined` before the input is parsed.
   */
  input: { node: InputNode; document: unknown; sources: Array<string> | undefined } | undefined
  /**
   * Collected by the passes, and by `Diagnostics.report` from adapters and generators while `runPasses` runs.
   */
  readonly diagnostics: Array<Diagnostic> = []
  // The input as the adapter reads it. `undefined` before `resolve`, and without an adapter.
  #source: AdapterSource | undefined
  // The directories `output.clean` empties right before the write. Empty before `resolve`.
  #cleanPaths: Array<string> = []
  // One entry per plugin, with its template context, its time and the error that stopped it. Empty before `#start`.
  #states: Array<PluginState> = []

  /**
   * The plugin called `name`. Throws `KUBB_PLUGIN_NOT_FOUND` without one. An arrow, so it works when passed on alone.
   */
  readonly requirePlugin = (name: string, requiredBy?: string): Plugin => {
    const plugin = this.plugins.get(name)
    if (plugin) return plugin

    throw pluginNotFoundError({ pluginName: name, requiredBy })
  }

  constructor(config: Config, { run, signal, git, sharedSchemas }: BuildOptions = {}) {
    this.config = config
    this.run = run
    this.signal = AbortSignal.any([signal, run?.signal].filter((item) => item !== undefined))
    this.git = git
    this.sharedSchemas = sharedSchemas
    this.adapter = config.adapter
  }

  /**
   * Resolves the config, runs the passes, and releases what they held. A failure before the passes is the one
   * diagnostic of a result without files. Only an aborted `signal` rejects.
   */
  async generate(): Promise<BuildResult> {
    try {
      this.signal.throwIfAborted()
      this.resolve()
      const { diagnostics, files } = await this.runPasses()
      const { input } = this

      return { diagnostics, files, input: input?.node, document: input?.document, sources: input?.sources }
    } catch (caughtError) {
      if (this.signal.aborted) throw caughtError

      return { files: [], diagnostics: [Diagnostics.from(caughtError)], input: undefined, document: undefined }
    } finally {
      this.dispose()
    }
  }

  /**
   * The passes, top to bottom. A pass that throws ends the generation with the diagnostics collected so far, and
   * the files generated so far. Each plugin also contributes a `timing` diagnostic for the run summary. `files` carry
   * their printed `text` when `output.write` is `false`.
   */
  async runPasses(): Promise<Pick<BuildResult, 'diagnostics' | 'files'>> {
    // Make `this.diagnostics` the active sink so deep code (adapter parse, generators) can report into this
    // generation via `Diagnostics.report`.
    return Diagnostics.scope(
      (diagnostic) => this.diagnostics.push(diagnostic),
      async () => {
        let files: Array<GeneratedFile>
        try {
          await this.#parse()
          await this.setupPlugins()
          await this.#start()
          await this.#walk()
          this.#inline()
          await this.#finalize()
          this.#barrels()
          files = await this.#write()
        } catch (caughtError) {
          // The adapter settles first, so its problem is listed before the one that ended the generation.
          await this.#settle()
          this.diagnostics.push(Diagnostics.from(caughtError))

          return { diagnostics: Diagnostics.dedupe(this.#withoutIgnored()), files: this.fileManager.files }
        }
        await this.#settle()

        return { diagnostics: Diagnostics.dedupe(this.#withoutIgnored()), files }
      },
    )
  }

  /**
   * Works out the shared folder and the directories `output.clean` empties, normalizes, checks and orders the plugins, and reads
   * `config.input` into the source the adapter parses.
   * Throws `KUBB_CLEAN_ROOT` when a directory to empty is the project root or a parent of it.
   */
  resolve(): void {
    const { config, sharedSchemas } = this
    const sharedDir = getSharedDir(config)
    if (sharedDir && sharedSchemas) this.shared = { path: sharedDir, schemas: sharedSchemas.names, written: sharedSchemas.written }

    const dirsToClean: Array<[option: string, dir: string]> = []
    if (config.output.clean) dirsToClean.push(['output.path', getOutputDir(config)])
    if (this.shared && sharedSchemas?.clean) dirsToClean.push(['shared.path', this.shared.path])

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
    this.#cleanPaths = dirsToClean.map(([, dir]) => dir)

    for (const plugin of resolvePlugins(config)) this.plugins.set(plugin.name, plugin)
    if (config.adapter) this.#source = inputToAdapterSource(config)
  }

  /**
   * Parses the input with the adapter into `input`. A config without an adapter has no input.
   */
  async #parse(): Promise<void> {
    this.signal.throwIfAborted()
    if (!this.adapter || !this.#source) return

    const { node, document, sources } = await parseAdapterSource({
      adapter: this.adapter,
      source: this.#source,
      signal: this.signal,
      git: this.git,
    })
    this.input = { node, document, sources }
  }

  /**
   * Runs each plugin's `setup`, in plugin order, and keeps what it returns on the plugin: the resolved options,
   * the resolver, the templates, the macros, the printer and `finalize`. The files go to the file manager.
   */
  async setupPlugins(): Promise<void> {
    for (const plugin of this.plugins.values()) {
      this.signal.throwIfAborted()
      const ctx: KubbPluginSetupContext = {
        config: this.config,
        document: this.input?.document,
        plugin: { name: plugin.name, meta: plugin.meta },
        options: plugin.options,
        requirePlugin: (name: string) => this.requirePlugin(name, plugin.name),
        memo: this.memo,
      }

      try {
        const { name } = plugin
        const parts = toParts({ plugin: name, returned: await plugin.setup?.(ctx.options, ctx) })
        const resolver = setResolver({ build: this, plugin, resolver: parts.resolver || undefined })
        // oxlint-disable-next-line typescript/unbound-method -- The walk calls `render` with its arguments alone, never with `this`.
        plugin.templates = present(parts.templates).map(({ kind, render }) => ({ name: `${name} ${kind} template`, kind, render: render as never }))
        plugin.macros = present(parts.macros)
        plugin.printer = parts.printer || undefined
        plugin.finalize = parts.finalize || undefined
        for (const [provideName, provided] of Object.entries<ProvidedPart | false | null | undefined>(parts.provides || {})) {
          if (!provided) continue
          registerProvided({ build: this, plugin: name, name: provideName, resolver: () => provided.resolver(resolver), priority: provided.priority })
        }
        // Also without a `setup`, so the next plugins and the walk read checked options with their defaults.
        plugin.options = normalizePluginOptions({ ...plugin.options, ...parts.options }, name)
        this.fileManager.add(...present(parts.files).map((file) => ast.factory.createFile(file)))
      } catch (caughtError) {
        // Attributed to the plugin, so the run summary counts it as a failed plugin.
        throw new Diagnostics.Error(Diagnostics.fromExtension(caughtError, { kind: 'plugin', extension: plugin }))
      }
    }
  }

  /**
   * Reports the parsed input, calls `kubb:plugins:start`, and starts one action per plugin.
   */
  async #start(): Promise<void> {
    const { adapter, config, input } = this

    if (adapter && input) {
      const { meta, schemas, operations } = input.node
      this.#emit({
        type: eventName.stepDone,
        data: {
          step: 'parse',
          adapter: { name: adapter.name },
          nodeCounts: { schemas: schemas.length, operations: operations.length },
          title: meta?.title,
          input: formatInput(config),
        },
      })
      await this.run?.notify('kubb:plugins:start', { config, adapter })
    }

    this.#states = [...this.plugins.values()].map((plugin): PluginState => ({
      plugin,
      context: createTemplateContext(this, plugin),
      elapsedMs: 0,
      error: undefined,
      crashSite: undefined,
    }))

    if (this.#states.length) this.#emit({ type: eventName.stepStart, data: { step: 'plugins', total: this.#states.length } })
    for (const { plugin } of this.#states) {
      const { name } = plugin
      this.#emit({ type: eventName.actionStart, data: { id: `plugin:${name}`, kind: 'plugin', step: 'plugins', name } })
      await nextTurn()
    }
  }

  /**
   * Walks schemas and operations through every plugin's templates, and adds the files they return. The walk is
   * node-outer: each node goes to every plugin in dependency order, schemas before operations, so file output stays
   * deterministic across runs.
   *
   * A failing plugin is dropped from the remaining walk, without aborting the other plugins.
   */
  async #walk(): Promise<void> {
    if (!this.input) return

    const { fileManager } = this
    const { schemas, operations } = this.input.node

    // Every plugin starts, also one without templates, so its resolver knows the tags of the document.
    for (const state of this.#states) await runStep({ state, step: () => startWalk({ plugin: state.plugin, ctx: state.context }) })
    const states = this.#states.filter((state) => state.plugin.walk)
    if (states.length === 0) return

    const nodes = [...schemas, ...operations]
    for (const [index, node] of nodes.entries()) {
      for (const state of states) {
        await runStep({
          state,
          node,
          step: async () => fileManager.add(...(await visitNode({ build: this, plugin: state.plugin, node, ctx: state.context }))),
        })
      }
      const completed = index + 1
      // One event per whole percent, since a spec can hold thousands of nodes and Studio keeps the newest 2,000 events.
      if (toPercent({ completed, total: nodes.length }) === toPercent({ completed: index, total: nodes.length })) continue
      this.#emit({ type: eventName.stepProgress, data: { step: 'plugins', nodes: { completed, total: nodes.length } } })
      await nextTurn()
      this.signal.throwIfAborted()
    }

    for (const state of states) {
      await runStep({ state, step: async () => fileManager.add(...(await endWalk({ build: this, plugin: state.plugin, ctx: state.context }))) })
    }
  }

  /**
   * Moves inline sources into the files that import them and drops the virtual files, before `finalize`, the
   * barrels and the write see them.
   */
  #inline(): void {
    const { fileManager } = this
    const { files, virtualPaths, problems } = typescript.createFileInliner().inline(fileManager.files)

    if (virtualPaths.length === 0) return

    fileManager.replace(...files)
    fileManager.delete(...virtualPaths)
    // One diagnostic lists every problem, so the summary shows them together.
    if (problems.length > 0) {
      Diagnostics.report({
        code: Diagnostics.code.inlineFailed,
        severity: 'error',
        message: problems.map(({ path, message }) => `${path}: ${message}`).join('\n'),
        help: 'Give every name the file imports an inline definition, generate the importing file as `.ts` or `.tsx`, or stop marking the source as inline.',
      })
    }
  }

  /**
   * Runs each plugin's `finalize`, merges the files it returns, then ends every plugin in plugin order, so its
   * duration and success cover `finalize` too.
   */
  async #finalize(): Promise<void> {
    const { fileManager } = this
    const states = this.#states

    this.signal.throwIfAborted()
    for (const state of states) {
      await runStep({
        state,
        step: async () => {
          const files = await state.plugin.finalize?.(fileManager.files, state.context)
          if (files) fileManager.add(...files.map((file) => ast.factory.createFile(file)))
        },
      })
    }
    // `runStep` keeps a canceled `finalize` as that plugin's error, so check again before the output folder is emptied.
    this.signal.throwIfAborted()

    for (const state of states) this.diagnostics.push(...(await this.#endPlugin(state)))
  }

  async #endPlugin({ plugin, elapsedMs, error, crashSite }: PluginState): Promise<Array<Diagnostic>> {
    // Rounded here and not per step, so many short steps still add up.
    const duration = Math.round(elapsedMs * 100) / 100
    const { name } = plugin
    const action = { id: `plugin:${name}`, kind: 'plugin', step: 'plugins', name, duration }
    this.#emit({
      type: eventName.actionDone,
      data: error ? { ...action, status: 'failed', error: { message: error.message } } : { ...action, status: 'success' },
    })
    await nextTurn()

    const timing = Diagnostics.performance({ plugin: name, duration })
    if (!error) return [timing]

    const diagnostic = Diagnostics.fromExtension(error, { kind: 'plugin', extension: plugin })
    const site = diagnostic.code === Diagnostics.code.pluginFailed && !diagnostic.location ? crashSite : undefined
    return [
      site
        ? { ...diagnostic, message: `While generating ${site.label}: ${diagnostic.message}`, ...(site.location ? { location: site.location } : {}) }
        : diagnostic,
      timing,
    ]
  }

  /**
   * Adds the barrel files `output.barrel` asks for, which ends the `plugins` step. They see the files of every
   * plugin, those added in `finalize` too.
   */
  #barrels(): void {
    const { config, fileManager } = this
    const states = this.#states
    fileManager.add(...createBarrels({ files: fileManager.files, config, plugins: states.map((state) => state.plugin) }))
    if (states.length) this.#emit({ type: eventName.stepDone, data: { step: 'plugins' } })
  }

  /**
   * Calls `kubb:plugins:done` with every file, empties the directories to clean, then writes every generated
   * file once, after `finalize` and the barrels have had their chance to add more. Writing mid-generation measured no
   * faster in practice, so a single pass keeps the pipeline simpler.
   */
  async #write(): Promise<Array<GeneratedFile>> {
    const { config, fileManager } = this
    const writes = config.output.write !== false

    await this.run?.notify('kubb:plugins:done', { config, files: fileManager.files })

    // One folder at a time, since a shared folder can sit inside the output folder. A run that writes nothing empties nothing.
    if (writes) for (const cleanPath of this.#cleanPaths) await emptyDir(cleanPath)

    return fileManager.write(fileManager.files, {
      write: writes,
      signal: this.signal,
      cleaned: this.#cleanPaths,
      shared: this.shared,
      run: this.run,
      config,
    })
  }

  /**
   * Settles the adapter, also after a failed pass. Reports a rejection, always as an error, instead of throwing.
   */
  async #settle(): Promise<void> {
    const { adapter } = this
    if (!adapter?.settle) return
    try {
      await adapter.settle()
    } catch (error) {
      Diagnostics.report({ ...Diagnostics.fromExtension(error, { kind: 'adapter', extension: adapter }), severity: 'error' })
    }
  }

  /** Sends an event of the run. Without a `run` nobody follows it. */
  #emit(event: KubbEventInput): void {
    this.run?.emit(event)
  }

  /** Drops the non-error problems whose code `config.diagnostics.ignore` lists. */
  #withoutIgnored(): Array<Diagnostic> {
    const { config, diagnostics } = this
    const ignore = new Set<string>(config.diagnostics?.ignore)
    if (!ignore.size) return diagnostics
    return diagnostics.filter((diagnostic) => !Diagnostics.isProblem(diagnostic) || diagnostic.severity === 'error' || !ignore.has(diagnostic.code))
  }

  /**
   * Releases the files, the parsed input and the memo, so repeated runs do not leak.
   */
  dispose(): void {
    // The returned `files` array still references any FileNodes the caller needs to inspect.
    this.fileManager.dispose()
    this.input = undefined
    this.#source = undefined
    this.#states = []
    this.#store.clear()
  }
}

// The config's input as a log shows it: a file path as written, or a URL without its query, which can hold a token.
function formatInput(config: Config): string | undefined {
  const input = getInputPath(config)
  if (!input) return undefined

  const kind = getInputKind(input)
  if (kind === 'file') return input
  if (kind !== 'url' || !URL.canParse(input)) return undefined

  const { origin, pathname } = new URL(input)

  return `${origin}${pathname}`
}

const toPercent = ({ completed, total }: { completed: number; total: number }) => Math.floor((completed * 100) / total)

/**
 * Where a generator crashed: a label naming the node and, when the adapter set one, the node's
 * pointer into the input.
 */
function getCrashSite(node: SchemaNode | OperationNode): CrashSite {
  if (node.kind === ast.node.kinds.schema) {
    const label = node.name ? `schema "${node.name}"` : 'an inline schema'
    return { label, location: node.pointer ? { kind: 'schema', pointer: node.pointer } : undefined }
  }
  const label = node.method && node.path ? `operation "${node.operationId}" (${node.method.toUpperCase()} ${node.path})` : `operation "${node.operationId}"`
  return { label, location: node.pointer ? { kind: 'operation', pointer: node.pointer } : undefined }
}

/**
 * Runs one step of a plugin and adds its time to `state.elapsedMs`, also when the step throws. The walk takes turns
 * between plugins, so one start time per plugin would count the other plugins too. A plugin that failed in an earlier
 * step is skipped. A step that throws sets `state.error`, and `state.crashSite` when it was visiting `node`.
 */
async function runStep({ state, step, node }: { state: PluginState; step: () => unknown; node?: SchemaNode | OperationNode | undefined }): Promise<void> {
  if (state.error) return
  const start = performance.now()
  try {
    await step()
  } catch (caughtError) {
    state.error = toError(caughtError)
    if (node) state.crashSite = getCrashSite(node)
  } finally {
    state.elapsedMs += performance.now() - start
  }
}

/**
 * The template context of a plugin, shared by the walk and its `finalize`.
 */
export function createTemplateContext(build: Generation, plugin: NormalizedPlugin): TemplateContext {
  // Collect into the active build only. `generate` sends each collected diagnostic once after the build, so an event
  // here would show it twice.
  const report = (diagnostic: Omit<ProblemDiagnostic, 'plugin'>): void => {
    Diagnostics.report({ ...diagnostic, plugin: plugin.name })
  }

  return toTemplateContext({
    build,
    plugin,
    base: {
      config: build.config,
      signal: build.signal,
      get root(): string {
        return getOutputDir(build.config)
      },
      plugin,
      get plugins(): Array<NormalizedPlugin> {
        return [...build.plugins.values()]
      },
      getPlugin: (name: string) => build.plugins.get(name),
      // Close over the owning plugin so a missing dependency error names who required it.
      requirePlugin: (name: string) => build.requirePlugin(name, plugin.name),
      memo: build.memo,
      getFile: (path: string) => build.fileManager.get(path),
      get meta(): InputMeta {
        return build.input?.node.meta ?? {}
      },
      get schemas(): ReadonlyArray<SchemaNode> {
        return build.input?.node.schemas ?? []
      },
      get operations(): ReadonlyArray<OperationNode> {
        return build.input?.node.operations ?? []
      },
      get adapter(): Adapter {
        // `undefined` only in the `finalize` of a config without an adapter, which types it so. The walk only runs with one.
        return build.adapter as Adapter
      },
      warn(message, options) {
        report({ code: Diagnostics.code.pluginWarning, severity: 'warning', message, ...options })
      },
      error(error, options) {
        if (Diagnostics.isError(error)) {
          report({ ...options, ...error.diagnostic })
          return
        }
        const cause = typeof error === 'string' ? undefined : error
        report({ code: Diagnostics.code.pluginFailed, severity: 'error', message: typeof error === 'string' ? error : error.message, cause, ...options })
      },
      info(message, options) {
        report({ code: Diagnostics.code.pluginInfo, severity: 'info', message, ...options })
      },
    },
  })
}
