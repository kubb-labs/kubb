import { emptyDir, getInputPath, isRecord, memo as storeMemo, nextTurn, toError } from '@internals/utils'
import { ast, type InputMeta, type InputNode, type OperationNode, type SchemaNode } from '@kubb/ast'
import { Diagnostics } from './diagnostics.ts'
import type { Diagnostic, DiagnosticError, DiagnosticLocation, ProblemDiagnostic } from './diagnostics.ts'
import type {
  KubbPluginSetupContext,
  Plugin,
  PluginName,
  ProvideName,
  ResolvePluginOptions,
  ResolverFor,
  Group,
  NormalizedPlugin,
  Output,
  PluginType,
  TemplateContext,
} from './plugin.ts'
import { type Build, createBuild, readResolver, registerProvided, setResolver } from './buildState.ts'
import { present, type ProvidedPart, toParts } from './setup.ts'
import { endWalk, startWalk, toTemplateContext, visitNode } from './templates.ts'
import { normalizeOutput } from './plugin.ts'
import { checkCompatibility, checkDependencies, type ExtensionKind, type ExtensionMeta, resolveMeta } from './extension.ts'
import { FileManager } from './fileManager.ts'
import { createBarrels } from './output/barrel.ts'
import * as typescript from './typescript/index.ts'
import { createMemo, type Memo } from './memo.ts'
import type { SharedSchemas } from './detectSharedSchemas.ts'
import { getInputKind, inputToAdapterSource, parseAdapterSource } from './input.ts'

import type { Config, GeneratedFile } from './types.ts'
import type { Adapter, AdapterSource } from './adapter.ts'
import type { GitInputOptions } from './gitInput.ts'
import type { Run } from './run.ts'
import { eventName, type KubbEventInput } from './kubbEvents.ts'
import { getOutputDir, getSharedDir } from './outputPaths.ts'

/**
 * Name of the `@kubb/plugin-barrel` plugin of Kubb 5.
 */
const BARREL_PLUGIN_NAME = 'plugin-barrel'

export type DriverOptions = {
  /**
   * Receives the build's events, and holds the listeners the build waits for.
   */
  run?: Run
  signal?: AbortSignal
  git?: GitInputOptions
  /**
   * The directories `output.clean` empties: the output directory, and the shared one when this build cleans it. Emptied
   * right before the files are written, so a run that fails earlier leaves the previous output in place.
   */
  cleanPaths?: Array<string>
  /**
   * What `detectSharedSchemas` worked out for this config.
   */
  sharedSchemas?: SharedSchemas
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

export type RequirePluginContext = {
  /**
   * Name of the plugin that declared the dependency, included in the error so users can
   * trace which plugin needs the missing one.
   */
  requiredBy?: string
}

/**
 * The options bag a `NormalizedPlugin` starts with before a plugin refines it: a directory output
 * at the plugin root and empty filter lists.
 */
const defaultPluginOptions = (): NormalizedPlugin['options'] => ({ output: { path: '.', mode: 'directory' }, exclude: [], override: [] })

/**
 * Fills in the `output`, `exclude`, and `override` a `NormalizedPlugin` needs from a plugin's raw
 * options, running `output` through `normalizeOutput`.
 */
function normalizePluginOptions(rawOptions: Plugin['options'], pluginName: string): NormalizedPlugin['options'] {
  const options: NormalizedPlugin['options'] = { ...defaultPluginOptions(), ...(rawOptions ?? {}) }
  const group = 'group' in options ? (options.group as Group | null | undefined) : undefined
  options.output = normalizeOutput({ output: options.output, group, pluginName })
  // An override replaces `output` as a whole, so its `output` needs the same `mode` default.
  options.override = options.override?.map((entry) => {
    const { output } = entry.options as { output?: Output }
    if (!output) return entry
    const entryGroup = 'group' in entry.options ? (entry.options.group as Group | null | undefined) : group
    return { ...entry, options: { ...entry.options, output: normalizeOutput({ output, group: entryGroup, pluginName }) } }
  })
  assertFilterPatterns({ options, pluginName })
  return options
}

// Throws `KUBB_INVALID_PLUGIN_OPTIONS` for a filter that is not an object or whose pattern is not a valid regular expression, before the walk.
function assertFilterPatterns({ options, pluginName }: { options: NormalizedPlugin['options']; pluginName: string }): void {
  const lists = { include: options.include, exclude: options.exclude, override: options.override }
  for (const [option, filters] of Object.entries(lists)) {
    for (const filter of filters ?? []) assertFilter({ filter, option, pluginName })
  }
}

function assertFilter({ filter, option, pluginName }: { filter: unknown; option: string; pluginName: string }): void {
  const invalid = ({ message, help, cause }: { message: string; help: string; cause?: Error }) =>
    new Diagnostics.Error({
      code: Diagnostics.code.invalidPluginOptions,
      severity: 'error',
      plugin: pluginName,
      message: `Plugin "${pluginName}" ${message}`,
      help,
      location: { kind: 'config' },
      cause,
    })
  if (typeof filter !== 'object' || filter === null) {
    throw invalid({
      message: `has an \`${option}\` entry ${JSON.stringify(filter)} that is not a filter object.`,
      help: "Pass objects such as `{ type: 'tag', pattern: 'pet' }`.",
    })
  }
  if (!('pattern' in filter) || typeof filter.pattern !== 'string') return
  try {
    RegExp(filter.pattern)
  } catch (error) {
    const cause = toError(error)
    const type = 'type' in filter ? String(filter.type) : 'unknown'
    throw invalid({
      message: `has an invalid \`${option}\` pattern ${JSON.stringify(filter.pattern)} for type "${type}": ${cause.message}`,
      help: 'Fix the regular expression, or escape special characters such as `(` and `[` to match them literally.',
      cause,
    })
  }
}

type PluginRun = {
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

/**
 * Runs one step of a plugin and adds its time to `run.elapsedMs`, also when the step throws. The walk
 * takes turns between plugins, so one start time per plugin would count the other plugins too.
 */
async function timeHook(run: Pick<PluginRun, 'elapsedMs'>, hook: () => unknown): Promise<void> {
  const start = performance.now()
  try {
    await hook()
  } finally {
    run.elapsedMs += performance.now() - start
  }
}

const exampleFactory: Record<ExtensionKind, string> = { plugin: 'pluginTs()', adapter: 'adapterOas()' }

/**
 * Throws `KUBB_INVALID_PLUGIN_OPTIONS` when an extension in the config is not an object, such as a
 * factory passed without calling it.
 */
function assertExtension({ extension, kind, path }: { extension: unknown; kind: ExtensionKind; path: string }): void {
  if (typeof extension === 'object' && extension !== null) return

  const expected = kind === 'adapter' ? 'an adapter' : `a ${kind}`
  // A factory of `defineExtension` has an internal function name, so the user knows it by the name in its `meta`.
  const factory = typeof extension === 'function' ? (extension as { meta?: ExtensionMeta }).meta?.name : undefined
  if (factory) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidPluginOptions,
      severity: 'error',
      message: `${path} is the factory of "${factory}", not ${expected}.`,
      help: `Call the factory, such as \`${exampleFactory[kind]}\`.`,
      location: { kind: 'config' },
    })
  }

  const name = typeof extension === 'function' ? extension.name || `${kind}Name` : undefined
  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidPluginOptions,
    severity: 'error',
    message: name ? `${path} is a function ("${name}"), not ${expected}.` : `${path} is ${extension === null ? 'null' : typeof extension}, not ${expected}.`,
    help: name ? `Call it: ${name}()` : `Pass the result of ${expected} factory, for example \`${exampleFactory[kind]}\`, or remove the entry.`,
    location: { kind: 'config' },
  })
}

const toPercent = ({ completed, total }: { completed: number; total: number }) => Math.floor((completed * 100) / total)

type CrashSite = { label: string; location?: DiagnosticLocation }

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
 * Runs one step of a plugin and times it. A plugin that failed in an earlier step is skipped. A step that throws sets
 * `state.error`, and `state.crashSite` when it was visiting `node`.
 */
async function runStep({ state, step, node }: { state: PluginRun; step: () => unknown; node?: SchemaNode | OperationNode }): Promise<void> {
  if (state.error) return
  try {
    await timeHook(state, step)
  } catch (caughtError) {
    state.error = toError(caughtError)
    if (node) state.crashSite = getCrashSite(node)
  }
}

export class Driver {
  readonly config: Config
  readonly options: DriverOptions
  readonly #run: Run | undefined

  /**
   * What the adapter parsed for this run: the `InputNode`, the source document it came from, and the files and URLs
   * that parse read. `null` before parsing. `sources` is `undefined` when the adapter does not track them.
   */
  input: { node: InputNode; document: unknown; sources: Array<string> | undefined } | null = null

  adapter: Adapter | null = null
  /**
   * Raw adapter source so `adapter.parse()` can run lazily.
   * Intentionally outlives the build, cleared by `dispose()`.
   */
  #adapterSource: AdapterSource | null = null

  /**
   * Central file store for all generated files.
   */
  readonly fileManager = new FileManager()
  readonly plugins = new Map<string, NormalizedPlugin>()
  readonly #memo = new Map<string, unknown>()
  readonly memo: Memo = createMemo(this.#memo)
  readonly #contexts = new Map<NormalizedPlugin, TemplateContext>()
  /**
   * What the plugins of this build share: the provided resolvers and the paths `ctx.from` named.
   */
  readonly #build: Build

  constructor(config: Config, options: DriverOptions = {}) {
    this.config = config
    this.options = options
    this.#run = options.run
    this.adapter = config.adapter ?? null
    this.#build = createBuild({ config, plugins: this.plugins })
  }

  get #shared(): { path: string; schemas: Array<string>; written: Map<string, string> } | undefined {
    const path = getSharedDir(this.config)
    const { sharedSchemas } = this.options
    if (!path || !sharedSchemas) return undefined
    return { path, schemas: sharedSchemas.names, written: sharedSchemas.written }
  }

  /**
   * Checks the adapter's `meta.compatibility`, then normalizes, checks and orders every configured plugin.
   * A plugin that another lists as a dependency runs first. When the config has an adapter, the adapter
   * source is resolved from the input so `run` can parse it later.
   */
  async setup() {
    this.options.signal?.throwIfAborted()
    const { adapter } = this.config
    if (adapter) {
      assertExtension({ extension: adapter, kind: 'adapter', path: 'adapter' })
      checkCompatibility(resolveMeta(adapter), 'adapter')
    }

    // Plugins are keyed by name, so a second entry with the same name would silently replace the first.
    const names = new Set<string>()
    const normalized = this.#sortPlugins(
      this.config.plugins.flatMap((rawPlugin, index) => {
        assertExtension({ extension: rawPlugin, kind: 'plugin', path: `plugins[${index}]` })
        const meta = resolveMeta(rawPlugin)
        // Core writes the barrels, so `pluginBarrel()` of Kubb 5 has nothing left to do. Skipping it keeps one config
        // valid on Kubb 5 and Kubb 6.
        if (meta.name === BARREL_PLUGIN_NAME) return []
        checkCompatibility(meta)

        if (names.has(meta.name)) {
          throw new Diagnostics.Error({
            code: Diagnostics.code.invalidPluginOptions,
            severity: 'error',
            message: `Plugin "${meta.name}" appears twice in \`plugins\`.`,
            help: 'Remove the duplicate, or merge its options.',
            location: { kind: 'config' },
          })
        }
        names.add(meta.name)
        // Only a plugin built for Kubb 5 has listeners here. Ignoring them would drop what the plugin did in them without a word.
        if ('hooks' in rawPlugin && isRecord(rawPlugin.hooks) && Object.values(rawPlugin.hooks).some(Boolean)) {
          throw new Diagnostics.Error({
            code: Diagnostics.code.invalidPluginOptions,
            severity: 'error',
            message: `Plugin "${meta.name}" has \`hooks\`, so it was built for Kubb 5.`,
            help: `Install a version of "${meta.name}" that supports Kubb 6. In your own plugin, move the listeners to \`finalize\`.`,
            location: { kind: 'config' },
          })
        }
        const normalizedPlugin: NormalizedPlugin = {
          name: meta.name,
          meta,
          dependencies:
            typeof rawPlugin.dependencies === 'function' ? rawPlugin.dependencies(rawPlugin.options ?? {}, { config: this.config }) : rawPlugin.dependencies,
          setup: rawPlugin.setup,
          renderer: rawPlugin.renderer,
          // `rawPlugin.options` is the user-supplied shape. `setupPlugins` fills in the normalized
          // `output`/`exclude`/`override` bag, once `setup` returned the resolved options.
          options: (rawPlugin.options ?? defaultPluginOptions()) as NormalizedPlugin['options'],
        }
        return [normalizedPlugin]
      }),
    )

    const byName = new Map(normalized.map((plugin) => [plugin.name, plugin]))
    for (const plugin of normalized) {
      checkDependencies({ name: plugin.name, dependencies: plugin.dependencies, plugins: byName })
    }

    if (this.config.adapter) {
      this.#adapterSource = inputToAdapterSource(this.config)
    }

    for (const plugin of normalized) {
      this.plugins.set(plugin.name, plugin)
    }
  }

  /**
   * Orders plugins so every dependency runs before its dependents (Kahn's algorithm), with
   * declaration order as the tiebreak.
   * A pairwise `Array.sort` comparator cannot do this: dependency relations are not transitive
   * at the comparator level, so a chain where A depends on B and B depends on C could come out
   * wrong when A and C are never compared directly. Dependencies on plugins missing from the
   * config are ignored here and surface later through `requirePlugin`.
   */
  #sortPlugins(plugins: Array<NormalizedPlugin>): Array<NormalizedPlugin> {
    const queue = [...plugins]
    const names = new Set(queue.map((plugin) => plugin.name))
    const blockedBy = new Map(
      queue.map((plugin) => {
        const dependencies = Array.isArray(plugin.dependencies) ? plugin.dependencies : Object.keys(plugin.dependencies ?? {})
        return [plugin.name, new Set(dependencies.filter((name) => names.has(name) && name !== plugin.name))]
      }),
    )

    // One plugin leaves `queue` per pass, so iterating once per plugin drains it. Each pass takes
    // the lowest-index plugin with no remaining blockers, preserving declaration order.
    const sorted: Array<NormalizedPlugin> = []
    for (const _ of plugins) {
      const index = queue.findIndex((plugin) => blockedBy.get(plugin.name)?.size === 0)
      if (index === -1) {
        throw new Diagnostics.Error({
          code: Diagnostics.code.invalidPluginOptions,
          severity: 'error',
          message: `Plugin dependencies form a cycle: ${queue.map((plugin) => plugin.name).join(' → ')}.`,
          help: 'Remove one of the `dependencies` entries so the plugins can be ordered.',
          location: { kind: 'config' },
        })
      }

      const [plugin] = queue.splice(index, 1)
      if (!plugin) break

      sorted.push(plugin)
      for (const blockers of blockedBy.values()) blockers.delete(plugin.name)
    }

    return sorted
  }

  /**
   * Parses the adapter source into `this.input`. Idempotent, so repeated calls from
   * `run` do not re-parse.
   */
  async #parseInput(): Promise<void> {
    if (this.input || !this.adapter || !this.#adapterSource) return

    this.options.signal?.throwIfAborted()
    const { node, document, sources } = await parseAdapterSource({
      adapter: this.adapter,
      source: this.#adapterSource,
      signal: this.options.signal,
      git: this.options.git,
    })
    this.input = { node, document, sources }
  }

  /**
   * Runs each plugin's `setup`, in plugin order, and keeps what it returns on the plugin: the resolved options, the
   * resolver, the templates, the macros, the printer and `finalize`. The files go to the file manager. Called once from
   * `run`, before `kubb:plugins:start`.
   */
  async setupPlugins(): Promise<void> {
    for (const plugin of this.plugins.values()) {
      this.options.signal?.throwIfAborted()
      const ctx: KubbPluginSetupContext = {
        config: this.config,
        document: this.input?.document ?? null,
        plugin: { name: plugin.name, meta: plugin.meta },
        options: plugin.options ?? {},
        requirePlugin: ((name: string) => this.requirePlugin(name, { requiredBy: plugin.name })) as KubbPluginSetupContext['requirePlugin'],
        memo: this.memo,
      }

      try {
        const { name } = plugin
        const parts = toParts({ plugin: name, returned: await plugin.setup?.(ctx.options, ctx) })
        const resolver = setResolver({ build: this.#build, plugin, resolver: parts.resolver || undefined })
        plugin.templates = present(parts.templates).map(({ kind, render }) => ({ name: `${name} ${kind} template`, kind, render: render as never }))
        plugin.macros = present(parts.macros)
        plugin.printer = parts.printer || undefined
        plugin.finalize = parts.finalize || undefined
        for (const [provideName, provided] of Object.entries<ProvidedPart | false | null | undefined>(parts.provides || {})) {
          if (!provided) continue
          registerProvided({ build: this.#build, plugin: name, name: provideName, resolver: () => provided.resolver(resolver), priority: provided.priority })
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

  // One folder at a time, since a shared folder can sit inside the output folder. A run that writes nothing empties nothing.
  async #clean(): Promise<void> {
    if (this.config.output.write === false) return
    for (const cleanPath of this.options.cleanPaths ?? []) await emptyDir(cleanPath)
  }

  /**
   * Runs the full plugin pipeline. Returns the diagnostics collected so far even
   * when an outer hook throws, since the orchestrator preserves partial state by capturing
   * the failure as a {@link Diagnostic} instead of propagating. Each plugin also
   * contributes a `timing` diagnostic for the run summary. `files` are the generated files,
   * each with its printed `text` when `output.write` is `false`.
   */
  async run(): Promise<{ diagnostics: Array<Diagnostic>; files: Array<GeneratedFile> }> {
    const { config, fileManager } = this
    const diagnostics: Array<Diagnostic> = []

    // Make `diagnostics` the active sink so deep code (adapter parse, generators) can
    // report into this run via `Diagnostics.report`.
    return Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      async () => {
        try {
          this.options.signal?.throwIfAborted()

          // Parse the adapter source into `this.input`.
          await this.#parseInput()
          // A resolver reads the shared-schema data when it is built, so it has to be there before setup.
          this.#build.shared = this.#shared
          await this.setupPlugins()

          if (this.adapter && this.input) {
            const { meta, schemas, operations } = this.input.node
            this.#emit({
              type: eventName.stepDone,
              data: {
                step: 'parse',
                adapter: { name: this.adapter.name },
                nodeCounts: { schemas: schemas.length, operations: operations.length },
                title: meta?.title,
                input: formatInput(config),
              },
            })
            await this.#run?.notify('kubb:plugins:start', { config, adapter: this.adapter })
          }

          const runs = [...this.plugins.values()].map((plugin): PluginRun => ({
            plugin,
            context: this.getContext(plugin),
            elapsedMs: 0,
            error: null,
            crashSite: undefined,
          }))

          if (runs.length) this.#emit({ type: eventName.stepStart, data: { step: 'plugins', total: runs.length } })
          for (const { plugin } of runs) {
            const { name } = plugin
            this.#emit({ type: eventName.actionStart, data: { id: `plugin:${name}`, kind: 'plugin', step: 'plugins', name } })
            await nextTurn()
          }
          await this.#walk(runs)
          this.#inlineFiles()
          this.options.signal?.throwIfAborted()
          for (const state of runs) await runStep({ state, step: () => this.#finalize(state) })
          // `runStep` keeps a canceled `finalize` as that plugin's error, so check again before the output folder is emptied.
          this.options.signal?.throwIfAborted()
          // Every plugin ends here, in plugin order, so its duration and success cover `finalize` too.
          for (const state of runs) diagnostics.push(...(await this.#finishPlugin(state)))
          // Barrels see the files of every plugin, those added in `finalize` too.
          fileManager.add(...createBarrels({ files: fileManager.files, config, plugins: runs.map((state) => state.plugin) }))
          if (runs.length) this.#emit({ type: eventName.stepDone, data: { step: 'plugins' } })

          await this.#run?.notify('kubb:plugins:done', { config, files: this.fileManager.files })

          // Write every generated file once, after `finalize` and the barrels have had their
          // chance to add more. Writing mid-generation measured no faster in practice, so a
          // single pass keeps the pipeline simpler.
          await this.#clean()

          const generated = await fileManager.write(fileManager.files, {
            write: config.output.write !== false,
            signal: this.options.signal,
            cleaned: this.options.cleanPaths,
            shared: this.#shared,
            run: this.#run,
            config,
          })

          await this.#settleAdapter()

          return { diagnostics: Diagnostics.dedupe(this.#withoutIgnored(diagnostics)), files: generated }
        } catch (caughtError) {
          await this.#settleAdapter()
          diagnostics.push(Diagnostics.from(caughtError))
          return { diagnostics: Diagnostics.dedupe(this.#withoutIgnored(diagnostics)), files: fileManager.files }
        }
      },
    )
  }

  // Reports a rejection, always as an error, instead of throwing, since a failed build settles the adapter too.
  async #settleAdapter(): Promise<void> {
    if (!this.adapter?.settle) return
    try {
      await this.adapter.settle()
    } catch (error) {
      Diagnostics.report({ ...Diagnostics.fromExtension(error, { kind: 'adapter', extension: this.adapter }), severity: 'error' })
    }
  }

  /**
   * Moves inline sources into the files that import them and drops the virtual files, before `finalize`
   * (barrels) and the write see them.
   */
  #inlineFiles(): void {
    const { files, virtualPaths, problems } = typescript.createFileInliner().inline(this.fileManager.files)

    if (virtualPaths.length === 0) return

    this.fileManager.replace(...files)
    this.fileManager.delete(...virtualPaths)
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
   * Runs the plugin's `finalize` and merges the files it returns into the build.
   */
  async #finalize({ plugin, context }: Pick<PluginRun, 'plugin' | 'context'>): Promise<void> {
    const files = await plugin.finalize?.(this.fileManager.files, context)
    if (files) this.fileManager.add(...files.map((file) => ast.factory.createFile(file)))
  }

  async #finishPlugin({ plugin, elapsedMs, error, crashSite }: Pick<PluginRun, 'plugin' | 'elapsedMs' | 'error' | 'crashSite'>): Promise<Array<Diagnostic>> {
    // Rounded here and not per step, so many short steps still add up.
    const duration = Math.round(elapsedMs * 100) / 100
    const { name } = plugin
    const action = { id: `plugin:${name}`, kind: 'plugin', step: 'plugins', name, duration }
    this.#emit({
      type: eventName.actionDone,
      data: error ? { ...action, status: 'failed', error: { message: error.message } } : { ...action, status: 'success' },
    })
    await nextTurn()

    const timing = Diagnostics.performance({ plugin: plugin.name, duration })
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

  /** Sends an event of the run. A build that nobody follows has none. */
  #emit(event: KubbEventInput): void {
    this.#run?.emit(event)
  }

  /**
   * Walks schemas and operations through every plugin's templates. The walk is node-outer: each
   * node goes to every plugin in dependency order, schemas before operations, so file output stays
   * deterministic across runs.
   *
   * A failing plugin is dropped from the remaining walk, without aborting the other plugins.
   */
  async #walk(runs: Array<PluginRun>): Promise<void> {
    if (!this.input) return

    const build = this.#build
    const { schemas, operations } = this.input.node

    // Every plugin starts, also one without templates, so its resolver knows the tags of the document.
    for (const state of runs) await runStep({ state, step: () => startWalk({ plugin: state.plugin, ctx: state.context }) })
    const states = runs.filter((run) => run.plugin.walk)
    if (states.length === 0) return

    const nodes = [...schemas, ...operations]
    for (const [index, node] of nodes.entries()) {
      for (const state of states) {
        await runStep({ state, node, step: async () => this.fileManager.add(...(await visitNode({ build, plugin: state.plugin, node, ctx: state.context }))) })
      }
      const completed = index + 1
      // One event per whole percent, since a spec can hold thousands of nodes and Studio keeps the newest 2,000 events.
      if (toPercent({ completed, total: nodes.length }) === toPercent({ completed: index, total: nodes.length })) continue
      this.#emit({ type: eventName.stepProgress, data: { step: 'plugins', nodes: { completed, total: nodes.length } } })
      await nextTurn()
      this.options.signal?.throwIfAborted()
    }

    for (const state of states) {
      await runStep({ state, step: async () => this.fileManager.add(...(await endWalk({ build, plugin: state.plugin, ctx: state.context }))) })
    }
  }

  /**
   * Releases what the build held. Called at the end of a build, so repeated builds do not leak.
   *
   * @internal
   */
  dispose(): void {
    // Release the FileNode cache and parsed adapter graph so memory is reclaimed
    // between builds. The returned `files` array still references any
    // FileNodes the caller needs to inspect.
    this.fileManager.dispose()
    this.input = null
    this.#adapterSource = null
    this.#memo.clear()
    this.#contexts.clear()
  }

  [Symbol.dispose](): void {
    this.dispose()
  }

  /**
   * Returns the plugin's template context, created once per plugin and shared by the walk and its `finalize`.
   */
  getContext<TOptions extends PluginType>(plugin: NormalizedPlugin<TOptions>): TemplateContext<TOptions> {
    const key = plugin as NormalizedPlugin
    return storeMemo(this.#contexts, key, () => this.#createContext(key)) as unknown as TemplateContext<TOptions>
  }

  /**
   * Returns the resolver a plugin name or a provided name reads. A name that is neither fails with `KUBB_PLUGIN_NOT_FOUND`.
   */
  getResolver<TName extends PluginName | ProvideName>(name: TName): ResolverFor<TName> {
    return readResolver({ build: this.#build, name, requirePlugin: (pluginName) => this.requirePlugin(pluginName) })
  }

  /** Drops the non-error problems whose code `config.diagnostics.ignore` lists. */
  #withoutIgnored(diagnostics: Array<Diagnostic>): Array<Diagnostic> {
    const ignore = new Set<string>(this.config.diagnostics?.ignore)
    if (!ignore.size) return diagnostics
    return diagnostics.filter((diagnostic) => !Diagnostics.isProblem(diagnostic) || diagnostic.severity === 'error' || !ignore.has(diagnostic.code))
  }

  #createContext(plugin: NormalizedPlugin): TemplateContext {
    const driver = this

    // Collect into the active build only. `Kubb` sends each collected diagnostic once after the build, so an event
    // here would show it twice.
    const report = (diagnostic: Omit<ProblemDiagnostic, 'plugin'>): void => {
      Diagnostics.report({ ...diagnostic, plugin: plugin.name })
    }

    return toTemplateContext({
      build: this.#build,
      plugin,
      base: {
        config: driver.config,
        signal: driver.options.signal,
        get root(): string {
          return getOutputDir(driver.config)
        },
        plugin,
        get plugins(): Array<NormalizedPlugin> {
          return [...driver.plugins.values()]
        },
        getPlugin: driver.getPlugin.bind(driver),
        // Close over the owning plugin so a missing dependency error names who required it.
        requirePlugin: ((name: string) => driver.requirePlugin(name, { requiredBy: plugin.name })) as TemplateContext['requirePlugin'],
        memo: driver.memo,
        getFile: (path: string) => driver.fileManager.get(path),
        get meta(): InputMeta {
          return driver.input?.node.meta ?? {}
        },
        get schemas(): ReadonlyArray<SchemaNode> {
          return driver.input?.node.schemas ?? []
        },
        get operations(): ReadonlyArray<OperationNode> {
          return driver.input?.node.operations ?? []
        },
        get adapter(): Adapter {
          // `null` only in the `finalize` of a config without an adapter, which types it so. The walk only runs with one.
          return driver.adapter!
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

  getPlugin<TName extends PluginName>(pluginName: TName): Plugin<ResolvePluginOptions<TName>> | undefined
  getPlugin(pluginName: string): Plugin | undefined {
    return this.plugins.get(pluginName)
  }

  /**
   * Like `getPlugin` but throws a descriptive error when the plugin is not found.
   */
  requirePlugin<TName extends PluginName>(pluginName: TName, context?: RequirePluginContext): Plugin<ResolvePluginOptions<TName>>
  requirePlugin(pluginName: string, context?: RequirePluginContext): Plugin {
    const plugin = this.getPlugin(pluginName)
    if (plugin) return plugin

    throw pluginNotFoundError({ pluginName, requiredBy: context?.requiredBy })
  }
}

/** The `KUBB_PLUGIN_NOT_FOUND` error `requirePlugin` throws, naming the plugin that needed it. */
function pluginNotFoundError({ pluginName, requiredBy }: { pluginName: string; requiredBy?: string }): DiagnosticError {
  const by = requiredBy ? ` by "${requiredBy}"` : ''
  const help = requiredBy ? ` (required by "${requiredBy}")` : ''

  return new Diagnostics.Error({
    code: Diagnostics.code.pluginNotFound,
    severity: 'error',
    message: `Plugin "${pluginName}" is required${by} but not found. Make sure it is included in your Kubb config.`,
    help: `Add "${pluginName}" to the \`plugins\` array in kubb.config.ts${help}, or remove the dependency on it.`,
    location: { kind: 'config' },
    ...(requiredBy ? { plugin: requiredBy } : {}),
  })
}
