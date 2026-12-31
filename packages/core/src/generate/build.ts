import { emptyDir, getInputPath, isPathInside, nextTurn, toError } from '@internals/utils'
import { ast, type InputMeta, type InputNode, type OperationNode, type SchemaNode } from '@kubb/ast'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import type { Diagnostic, DiagnosticLocation, ProblemDiagnostic } from '../diagnostics/diagnostics.ts'
import type { KubbPluginSetupContext, Plugin, NormalizedPlugin, TemplateContext } from '../plugin/plugin.ts'
import { type BuildState, createBuildState, registerProvided, setResolver } from './build-state.ts'
import { present, type ProvidedPart, toParts } from '../plugin/plugin-setup.ts'
import { endWalk, startWalk, toTemplateContext, visitNode } from '../plugin/template-walk.ts'
import { FileManager } from '../output/file-manager.ts'
import { createBarrels } from '../output/barrel.ts'
import * as typescript from '../typescript/index.ts'
import { createMemo, type Memo } from './memo.ts'
import type { SharedSchemas } from '../input/detect-shared-schemas.ts'
import { getInputKind, inputToAdapterSource, parseAdapterSource } from '../input/input.ts'
import type { Config, GeneratedFile } from '../config/config.ts'
import type { Adapter, AdapterSource } from '../plugin/adapter.ts'
import type { GitInputOptions } from '../input/git-input.ts'
import type { Run } from './create-run.ts'
import { eventName, type KubbEventInput } from './events.ts'
import { getOutputDir, getSharedDir } from '../output/output-paths.ts'
import { normalizePluginOptions, pluginNotFoundError, resolvePlugins } from '../plugin/resolve-plugins.ts'

export type BuildOptions = {
  /**
   * Receives the build's events, and holds the listeners the build waits for.
   */
  run?: Run
  signal?: AbortSignal
  git?: GitInputOptions
  /**
   * What `detectSharedSchemas` worked out for this config.
   */
  sharedSchemas?: SharedSchemas
}

/**
 * Everything one build of one config reads and writes. `createBuildContext` is the only place the options of a build
 * land, and every pass takes this object. It is also the {@link BuildState} the template runtime reads: the provided
 * resolvers, the paths `ctx.from` named and the schema paths.
 */
export type BuildContext = BuildState & {
  readonly config: Config
  readonly run: Run | undefined
  /**
   * Aborts when the caller's `signal` or the run's does.
   */
  readonly signal: AbortSignal
  readonly git: GitInputOptions | undefined
  readonly sharedSchemas: SharedSchemas | undefined
  readonly adapter: Adapter | null
  readonly fileManager: FileManager
  readonly memo: Memo
  /**
   * The plugins in the order they run, keyed by name. Empty before `resolve`.
   */
  readonly plugins: Map<string, NormalizedPlugin>
  /**
   * What the adapter parsed: the `InputNode`, the source document it came from, and the files and URLs that parse
   * read. `null` before `parse`.
   */
  input: { node: InputNode; document: unknown; sources: Array<string> | undefined } | null
  /**
   * The input as the adapter reads it. `null` before `resolve`, and without an adapter.
   */
  source: AdapterSource | null
  /**
   * The directories `output.clean` empties right before the write. Empty before `resolve`.
   */
  cleanPaths: Array<string>
  /**
   * One entry per plugin, with its template context, its time and the error that stopped it. Empty before `start`.
   */
  states: Array<PluginState>
  /**
   * Collected by the passes, and by `Diagnostics.report` from adapters and generators while `runPasses` runs.
   */
  readonly diagnostics: Array<Diagnostic>
  /**
   * The plugin called `name`. Throws `KUBB_PLUGIN_NOT_FOUND` without one.
   */
  requirePlugin(name: string, requiredBy?: string): Plugin
  /**
   * Releases the files, the parsed input and the memo, so repeated builds do not leak.
   */
  dispose(): void
}

export type PluginState = {
  plugin: NormalizedPlugin
  context: TemplateContext
  /**
   * Milliseconds spent in this plugin so far, unrounded.
   */
  elapsedMs: number
  /**
   * What a step of this plugin threw. A failed plugin skips its remaining steps.
   */
  error: Error | null
  /**
   * The node a template crashed on, so the diagnostic can name it.
   */
  crashSite: CrashSite | undefined
}

type CrashSite = { label: string; location?: DiagnosticLocation }

export type BuildResult = {
  files: Array<GeneratedFile>
  diagnostics: Array<Diagnostic>
  input: InputNode | null
  document: unknown
  sources?: Array<string>
}

export function createBuildContext(config: Config, options: BuildOptions = {}): BuildContext {
  const store = new Map<string, unknown>()
  const sharedDir = getSharedDir(config)
  const { sharedSchemas } = options

  const plugins = new Map<string, NormalizedPlugin>()

  const build: BuildContext = {
    // A resolver reads the shared-schema data when it is built, so it is there before `setupPlugins`.
    ...createBuildState({
      config,
      plugins,
      shared: sharedDir && sharedSchemas ? { path: sharedDir, schemas: sharedSchemas.names, written: sharedSchemas.written } : undefined,
    }),
    plugins,
    run: options.run,
    signal: AbortSignal.any([options.signal, options.run?.signal].filter((signal) => signal !== undefined)),
    git: options.git,
    sharedSchemas,
    adapter: config.adapter ?? null,
    fileManager: new FileManager(),
    memo: createMemo(store),
    input: null,
    source: null,
    cleanPaths: [],
    states: [],
    diagnostics: [],
    requirePlugin(name, requiredBy) {
      const plugin = build.plugins.get(name)
      if (plugin) return plugin

      throw pluginNotFoundError({ pluginName: name, requiredBy })
    },
    dispose() {
      // The returned `files` array still references any FileNodes the caller needs to inspect.
      build.fileManager.dispose()
      build.input = null
      build.source = null
      build.states = []
      store.clear()
    },
  }

  return build
}

/**
 * Builds one config: resolves it, runs the passes, and releases what they held. A failure before the passes is the
 * one diagnostic of a build without files. Only an aborted `signal` rejects.
 */
export async function build(context: BuildContext): Promise<BuildResult> {
  try {
    context.signal.throwIfAborted()
    resolve(context)
    const { diagnostics, files } = await runPasses(context)
    const { input } = context

    return { diagnostics, files, input: input?.node ?? null, document: input?.document ?? null, sources: input?.sources }
  } catch (caughtError) {
    if (context.signal.aborted) throw caughtError

    return { files: [], diagnostics: [Diagnostics.from(caughtError)], input: null, document: null }
  } finally {
    context.dispose()
  }
}

/**
 * The passes of a build, top to bottom. A pass that throws ends the build with the diagnostics collected so far, and
 * the files generated so far. Each plugin also contributes a `timing` diagnostic for the run summary. `files` carry
 * their printed `text` when `output.write` is `false`.
 */
export async function runPasses(context: BuildContext): Promise<Pick<BuildResult, 'diagnostics' | 'files'>> {
  // Make `context.diagnostics` the active sink so deep code (adapter parse, generators) can report into this build
  // via `Diagnostics.report`.
  return Diagnostics.scope(
    (diagnostic) => context.diagnostics.push(diagnostic),
    async () => {
      let files: Array<GeneratedFile>
      try {
        await parse(context)
        await setupPlugins(context)
        await start(context)
        await walk(context)
        inline(context)
        await finalize(context)
        barrels(context)
        files = await write(context)
      } catch (caughtError) {
        // The adapter settles first, so its problem is listed before the one that ended the build.
        await settle(context)
        context.diagnostics.push(Diagnostics.from(caughtError))

        return { diagnostics: Diagnostics.dedupe(withoutIgnored(context)), files: context.fileManager.files }
      }
      await settle(context)

      return { diagnostics: Diagnostics.dedupe(withoutIgnored(context)), files }
    },
  )
}

/**
 * Works out the directories `output.clean` empties, normalizes, checks and orders the plugins, and reads
 * `config.input` into the source the adapter parses.
 * Throws `KUBB_CLEAN_ROOT` when a directory to empty is the project root or a parent of it.
 */
export function resolve(context: BuildContext): void {
  const { config } = context
  const dirsToClean: Array<[option: string, dir: string]> = []
  if (config.output.clean) dirsToClean.push(['output.path', getOutputDir(config)])
  if (context.shared && context.sharedSchemas?.clean) dirsToClean.push(['shared.path', context.shared.path])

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
  context.cleanPaths = dirsToClean.map(([, dir]) => dir)

  for (const plugin of resolvePlugins(config)) context.plugins.set(plugin.name, plugin)
  if (config.adapter) context.source = inputToAdapterSource(config)
}

/**
 * Parses the input with the adapter into `context.input`. A config without an adapter has no input.
 */
async function parse(context: BuildContext): Promise<void> {
  context.signal.throwIfAborted()
  if (!context.adapter || !context.source) return

  const { node, document, sources } = await parseAdapterSource({
    adapter: context.adapter,
    source: context.source,
    signal: context.signal,
    git: context.git,
  })
  context.input = { node, document, sources }
}

/**
 * Runs each plugin's `setup`, in plugin order, and keeps what it returns on the plugin: the resolved options,
 * the resolver, the templates, the macros, the printer and `finalize`. The files go to the file manager.
 */
export async function setupPlugins(context: BuildContext): Promise<void> {
  for (const plugin of context.plugins.values()) {
    context.signal.throwIfAborted()
    const ctx: KubbPluginSetupContext = {
      config: context.config,
      document: context.input?.document ?? null,
      plugin: { name: plugin.name, meta: plugin.meta },
      options: plugin.options ?? {},
      requirePlugin: ((name: string) => context.requirePlugin(name, plugin.name)) as KubbPluginSetupContext['requirePlugin'],
      memo: context.memo,
    }

    try {
      const { name } = plugin
      const parts = toParts({ plugin: name, returned: await plugin.setup?.(ctx.options, ctx) })
      const resolver = setResolver({ build: context, plugin, resolver: parts.resolver || undefined })
      plugin.templates = present(parts.templates).map(({ kind, render }) => ({ name: `${name} ${kind} template`, kind, render: render as never }))
      plugin.macros = present(parts.macros)
      plugin.printer = parts.printer || undefined
      plugin.finalize = parts.finalize || undefined
      for (const [provideName, provided] of Object.entries<ProvidedPart | false | null | undefined>(parts.provides || {})) {
        if (!provided) continue
        registerProvided({ build: context, plugin: name, name: provideName, resolver: () => provided.resolver(resolver), priority: provided.priority })
      }
      // Also without a `setup`, so the next plugins and the walk read checked options with their defaults.
      plugin.options = normalizePluginOptions({ ...plugin.options, ...parts.options }, name)
      context.fileManager.add(...present(parts.files).map((file) => ast.factory.createFile(file)))
    } catch (caughtError) {
      // Attributed to the plugin, so the run summary counts it as a failed plugin.
      throw new Diagnostics.Error(Diagnostics.fromExtension(caughtError, { kind: 'plugin', extension: plugin }))
    }
  }
}

/**
 * Reports the parsed input, calls `kubb:plugins:start`, and starts one action per plugin.
 */
async function start(context: BuildContext): Promise<void> {
  const { adapter, config, input } = context

  if (adapter && input) {
    const { meta, schemas, operations } = input.node
    emit(context, {
      type: eventName.stepDone,
      data: {
        step: 'parse',
        adapter: { name: adapter.name },
        nodeCounts: { schemas: schemas.length, operations: operations.length },
        title: meta?.title,
        input: formatInput(config),
      },
    })
    await context.run?.notify('kubb:plugins:start', { config, adapter })
  }

  context.states = [...context.plugins.values()].map((plugin): PluginState => ({
    plugin,
    context: createTemplateContext(context, plugin),
    elapsedMs: 0,
    error: null,
    crashSite: undefined,
  }))

  if (context.states.length) emit(context, { type: eventName.stepStart, data: { step: 'plugins', total: context.states.length } })
  for (const { plugin } of context.states) {
    const { name } = plugin
    emit(context, { type: eventName.actionStart, data: { id: `plugin:${name}`, kind: 'plugin', step: 'plugins', name } })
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
async function walk(context: BuildContext): Promise<void> {
  if (!context.input) return

  const { fileManager } = context
  const { schemas, operations } = context.input.node

  // Every plugin starts, also one without templates, so its resolver knows the tags of the document.
  for (const state of context.states) await runStep({ state, step: () => startWalk({ plugin: state.plugin, ctx: state.context }) })
  const states = context.states.filter((state) => state.plugin.walk)
  if (states.length === 0) return

  const nodes = [...schemas, ...operations]
  for (const [index, node] of nodes.entries()) {
    for (const state of states) {
      await runStep({
        state,
        node,
        step: async () => fileManager.add(...(await visitNode({ build: context, plugin: state.plugin, node, ctx: state.context }))),
      })
    }
    const completed = index + 1
    // One event per whole percent, since a spec can hold thousands of nodes and Studio keeps the newest 2,000 events.
    if (toPercent({ completed, total: nodes.length }) === toPercent({ completed: index, total: nodes.length })) continue
    emit(context, { type: eventName.stepProgress, data: { step: 'plugins', nodes: { completed, total: nodes.length } } })
    await nextTurn()
    context.signal.throwIfAborted()
  }

  for (const state of states) {
    await runStep({ state, step: async () => fileManager.add(...(await endWalk({ build: context, plugin: state.plugin, ctx: state.context }))) })
  }
}

/**
 * Moves inline sources into the files that import them and drops the virtual files, before `finalize`, the
 * barrels and the write see them.
 */
function inline({ fileManager }: BuildContext): void {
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
async function finalize(context: BuildContext): Promise<void> {
  const { fileManager, states } = context

  context.signal.throwIfAborted()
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
  context.signal.throwIfAborted()

  for (const state of states) context.diagnostics.push(...(await endPlugin(context, state)))
}

/**
 * Adds the barrel files `output.barrel` asks for, which ends the `plugins` step. They see the files of every
 * plugin, those added in `finalize` too.
 */
function barrels(context: BuildContext): void {
  const { config, fileManager, states } = context
  fileManager.add(...createBarrels({ files: fileManager.files, config, plugins: states.map((state) => state.plugin) }))
  if (states.length) emit(context, { type: eventName.stepDone, data: { step: 'plugins' } })
}

/**
 * Calls `kubb:plugins:done` with every file of the build, empties `cleanPaths`, then writes every generated
 * file once, after `finalize` and the barrels have had their chance to add more. Writing mid-generation measured no
 * faster in practice, so a single pass keeps the pipeline simpler.
 */
async function write(context: BuildContext): Promise<Array<GeneratedFile>> {
  const { config, fileManager, cleanPaths } = context
  const writes = config.output.write !== false

  await context.run?.notify('kubb:plugins:done', { config, files: fileManager.files })

  // One folder at a time, since a shared folder can sit inside the output folder. A run that writes nothing empties nothing.
  if (writes) for (const cleanPath of cleanPaths) await emptyDir(cleanPath)

  return fileManager.write(fileManager.files, {
    write: writes,
    signal: context.signal,
    cleaned: cleanPaths,
    shared: context.shared,
    run: context.run,
    config,
  })
}

/**
 * Settles the adapter, also after a failed build. Reports a rejection, always as an error, instead of throwing.
 */
async function settle({ adapter }: BuildContext): Promise<void> {
  if (!adapter?.settle) return
  try {
    await adapter.settle()
  } catch (error) {
    Diagnostics.report({ ...Diagnostics.fromExtension(error, { kind: 'adapter', extension: adapter }), severity: 'error' })
  }
}

/** Sends an event of the run. A build that nobody follows has none. */
function emit(context: BuildContext, event: KubbEventInput): void {
  context.run?.emit(event)
}

/** Drops the non-error problems whose code `config.diagnostics.ignore` lists. */
function withoutIgnored({ config, diagnostics }: BuildContext): Array<Diagnostic> {
  const ignore = new Set<string>(config.diagnostics?.ignore)
  if (!ignore.size) return diagnostics
  return diagnostics.filter((diagnostic) => !Diagnostics.isProblem(diagnostic) || diagnostic.severity === 'error' || !ignore.has(diagnostic.code))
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
async function runStep({ state, step, node }: { state: PluginState; step: () => unknown; node?: SchemaNode | OperationNode }): Promise<void> {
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

async function endPlugin(context: BuildContext, { plugin, elapsedMs, error, crashSite }: PluginState): Promise<Array<Diagnostic>> {
  // Rounded here and not per step, so many short steps still add up.
  const duration = Math.round(elapsedMs * 100) / 100
  const { name } = plugin
  const action = { id: `plugin:${name}`, kind: 'plugin', step: 'plugins', name, duration }
  emit(context, {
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
 * The template context of a plugin, shared by the walk and its `finalize`.
 */
export function createTemplateContext(build: BuildContext, plugin: NormalizedPlugin): TemplateContext {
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
      getPlugin: ((name: string) => build.plugins.get(name)) as TemplateContext['getPlugin'],
      // Close over the owning plugin so a missing dependency error names who required it.
      requirePlugin: ((name: string) => build.requirePlugin(name, plugin.name)) as TemplateContext['requirePlugin'],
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
        // `null` only in the `finalize` of a config without an adapter, which types it so. The walk only runs with one.
        return build.adapter!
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
