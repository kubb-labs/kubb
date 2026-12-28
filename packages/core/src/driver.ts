import { memo as storeMemo, toError } from '@internals/utils'
import { ast, type FileNode, type InlineLanguage, type InputMeta, type InputNode, type OperationNode, type SchemaNode } from '@kubb/ast'
import { Diagnostics } from './diagnostics.ts'
import type { Diagnostic, DiagnosticError, DiagnosticLocation, ProblemDiagnostic } from './diagnostics.ts'
import type { PluginVisitContext } from './plugin.ts'
import type { InlineResult, Parser } from './parser.ts'
import type { KubbPluginSetupContext, Plugin, PluginName, ResolvePluginOptions, Group, NormalizedPlugin, Output, PluginType } from './plugin.ts'
import { normalizeOutput } from './plugin.ts'
import { reportBuildForm } from './deprecated.ts'
import { checkCompatibility, checkDependencies, type ExtensionKind, resolveMeta } from './extension.ts'
import { kubbContext, withContext } from './composables.ts'
import { FileManager, findParser, runParser } from './fileManager.ts'
import { createMemo, type Memo } from './memo.ts'
import type { Lockfile } from './lockfile.ts'
import type { SharedSchemas } from './detectSharedSchemas.ts'
import { inputToAdapterSource, parseAdapterSource } from './input.ts'

import type { Config, KubbHooks } from './types.ts'
import type { Adapter, AdapterSource } from './adapter.ts'
import { type Harness, resolveHarness } from './harness/harness.ts'
import type { Hookable } from './hookable.ts'
import { getOutputDir, getSharedDir } from './outputPaths.ts'

export type DriverOptions = {
  hooks: Hookable<KubbHooks>
  signal?: AbortSignal
  harness?: Harness
  /**
   * Passed to `fileManager.write` so files the output passes already normalized are left alone.
   */
  lockfile?: Lockfile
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

export type RequirePluginContext = {
  /**
   * Name of the plugin that declared the dependency, included in the error so users can
   * trace which plugin needs the missing one.
   */
  requiredBy?: string
}

const VISIT_HOOKS = ['kubb:plugin:visit:start', 'kubb:plugin:visit:schema', 'kubb:plugin:visit:operation', 'kubb:plugin:visit:end'] as const

function hasVisitHooks(plugin: NormalizedPlugin): boolean {
  return VISIT_HOOKS.some((name) => plugin.hooks?.[name])
}

/**
 * The options bag a `NormalizedPlugin` starts with before a plugin refines it: a directory output
 * at the plugin root and empty filter lists.
 */
const defaultPluginOptions = (): NormalizedPlugin['options'] => ({ output: { path: '.', mode: 'directory' }, exclude: [], override: [] })

/**
 * Fills in the `output`, `exclude`, and `override` a `NormalizedPlugin` needs from a plugin's raw
 * options, running `output` through `normalizeOutput`. Idempotent, so the driver can apply it after
 * `setOptions` has already run without disturbing an already-normalized bag.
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
  context: PluginVisitContext
  /**
   * Milliseconds spent in the hooks of this plugin so far, unrounded.
   */
  elapsedMs: number
}

/**
 * Runs one hook of a plugin and adds its time to `run.elapsedMs`, also when the hook throws. The walk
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

const exampleFactory: Record<ExtensionKind, string> = { plugin: 'pluginTs()', adapter: 'adapterOas()', parser: 'parserTs()' }

/**
 * Throws `KUBB_INVALID_PLUGIN_OPTIONS` when an extension in the config is not an object, such as a
 * factory passed without calling it.
 */
function assertExtension({ extension, kind, path }: { extension: unknown; kind: ExtensionKind; path: string }): void {
  if (typeof extension === 'object' && extension !== null) return

  const name = typeof extension === 'function' ? extension.name || `${kind}Name` : undefined
  const expected = kind === 'adapter' ? 'an adapter' : `a ${kind}`
  throw new Diagnostics.Error({
    code: Diagnostics.code.invalidPluginOptions,
    severity: 'error',
    message: name ? `${path} is a function ("${name}"), not ${expected}.` : `${path} is ${extension === null ? 'null' : typeof extension}, not ${expected}.`,
    help: name ? `Call it: ${name}()` : `Pass the result of ${expected} factory, for example \`${exampleFactory[kind]}\`, or remove the entry.`,
    location: { kind: 'config' },
  })
}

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

export class Driver {
  readonly config: Config
  readonly options: DriverOptions

  /**
   * What the adapter parsed for this run: the `InputNode`, the source document it came from, and the files and URLs
   * that parse read. `null` before parsing. `sources` is `undefined` when the adapter does not track them.
   */
  input: { node: InputNode; document: unknown; sources: Array<string> | undefined } | null = null

  /**
   * The `InputNode` produced by the adapter. Set after adapter setup.
   *
   * @deprecated Use `input.node`. Removed in Kubb v6.
   */
  get inputNode(): InputNode | null {
    return this.input?.node ?? null
  }

  adapter: Adapter | null = null
  /**
   * Raw adapter source so `adapter.parse()` can run lazily.
   * Intentionally outlives the build, cleared by `dispose()`.
   */
  #adapterSource: AdapterSource | null = null

  /**
   * Central file store for all generated files.
   * Plugins should use `this.addFile()` / `this.upsertFile()` (via their context) to
   * add files. This property gives direct read/write access when needed.
   */
  readonly fileManager = new FileManager()
  readonly plugins = new Map<string, NormalizedPlugin>()
  readonly #memo = new Map<string, unknown>()
  readonly memo: Memo = createMemo(this.#memo)
  readonly #contexts = new Map<NormalizedPlugin, PluginVisitContext>()

  /**
   * Removers for every listener the driver added (plugin, generator) so `dispose()` can detach
   * them in one pass. External `hooks.hook(...)` listeners are not tracked.
   */
  readonly #unhooks: Array<() => void> = []

  constructor(config: Config, options: DriverOptions) {
    this.config = config
    this.options = options
    this.adapter = config.adapter ?? null
  }

  get #shared(): { path: string; schemas: Array<string>; written: Map<string, string> } | undefined {
    const path = getSharedDir(this.config)
    const { sharedSchemas } = this.options
    if (!path || !sharedSchemas) return undefined
    return { path, schemas: sharedSchemas.names, written: sharedSchemas.written }
  }

  /**
   * Checks the adapter's and parsers' `meta.compatibility`, then normalizes and checks every configured plugin, orders them, and registers their lifecycle handlers.
   * A plugin that another lists as a dependency runs first, then `enforce: 'pre'` before
   * `'post'`. When the config has an adapter, the adapter source is resolved from the input
   * so `run` can parse it later.
   */
  async setup() {
    this.options.signal?.throwIfAborted()
    const { adapter, parsers } = this.config
    if (adapter) {
      assertExtension({ extension: adapter, kind: 'adapter', path: 'adapter' })
      if (adapter.meta) checkCompatibility(adapter.meta, 'adapter')
    }
    for (const [index, parser] of parsers.entries()) {
      assertExtension({ extension: parser, kind: 'parser', path: `parsers[${index}]` })
      if (parser.meta) checkCompatibility(parser.meta, 'parser')
    }

    // Plugins are keyed by name, so a second entry with the same name would silently replace the first.
    const names = new Set<string>()
    const normalized = this.#sortPlugins(
      this.config.plugins.map((rawPlugin, index) => {
        assertExtension({ extension: rawPlugin, kind: 'plugin', path: `plugins[${index}]` })
        if (rawPlugin.meta) checkCompatibility(rawPlugin.meta)

        const meta = resolveMeta(rawPlugin)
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
        const normalizedPlugin: NormalizedPlugin = {
          name: meta.name,
          meta,
          dependencies:
            typeof rawPlugin.dependencies === 'function' ? rawPlugin.dependencies(rawPlugin.options ?? {}, { config: this.config }) : rawPlugin.dependencies,
          enforce: rawPlugin.enforce,
          hooks: rawPlugin.hooks,
          setup: rawPlugin.setup,
          // `rawPlugin.options` is the user-supplied shape. The normalized `output`/`exclude`/`override`
          // bag is filled in by the post-setup `normalizePluginOptions` pass, after `setOptions` runs.
          options: (rawPlugin.options ?? defaultPluginOptions()) as NormalizedPlugin['options'],
        }
        return normalizedPlugin
      }),
    )

    const byName = new Map(normalized.map((plugin) => [plugin.name, plugin]))
    for (const plugin of normalized) {
      checkDependencies({ name: plugin.name, dependencies: plugin.dependencies, plugins: byName })
    }

    // Resolved before any listener is added, so an invalid input cannot leave listeners on the shared hooks.
    if (this.config.adapter) {
      this.#adapterSource = inputToAdapterSource(this.config)
    }

    for (const plugin of normalized) {
      this.#registerPlugin(plugin)
      this.plugins.set(plugin.name, plugin)
    }
  }

  /**
   * Orders plugins so every dependency runs before its dependents (Kahn's algorithm), with
   * `enforce` (`'pre'` before normal before `'post'`) and declaration order as tiebreaks.
   * A pairwise `Array.sort` comparator cannot do this: dependency relations are not transitive
   * at the comparator level, so a chain where A depends on B and B depends on C could come out
   * wrong when A and C are never compared directly. Dependencies on plugins missing from the
   * config are ignored here and surface later through `requirePlugin`.
   */
  #sortPlugins(plugins: Array<NormalizedPlugin>): Array<NormalizedPlugin> {
    const queue = [...plugins].sort((a, b) => ast.macro.compareOrder(a.enforce, b.enforce))
    const names = new Set(queue.map((plugin) => plugin.name))
    const blockedBy = new Map(
      queue.map((plugin) => {
        const dependencies = Array.isArray(plugin.dependencies) ? plugin.dependencies : Object.keys(plugin.dependencies ?? {})
        return [plugin.name, new Set(dependencies.filter((name) => names.has(name) && name !== plugin.name))]
      }),
    )

    // One plugin leaves `queue` per pass, so iterating once per plugin drains it. Each pass takes
    // the lowest-index plugin with no remaining blockers, preserving enforce and declaration order.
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

  get hooks() {
    return this.options.hooks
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
      harness: resolveHarness({ config: this.config, harness: this.options.harness }),
    })
    this.input = { node, document, sources }
  }

  /**
   * Registers a plugin's lifecycle hooks on the shared `Hookable` as pass-through listeners that
   * external tooling can observe via `hooks.hook(...)`. The returned remover is tracked for
   * `dispose`. `kubb:plugin:setup` is skipped here; `setupHooks` invokes it directly with a
   * plugin-scoped context.
   *
   * Each listener runs through `withContext`: an event fired inside a hook keeps that hook's context,
   * an event the driver fires gets the plugin's own visit context. That own context also comes last in
   * the arguments, for `kubb/kit` to pass as `ctx`. A listener that throws is
   * attributed to its plugin. During a build its error is reported as that plugin's failure and the
   * build goes on, so one plugin's listener cannot stop the others' output from being written.
   *
   * @internal
   */
  #registerPlugin(plugin: NormalizedPlugin): void {
    const { hooks } = plugin

    if (!hooks) return

    const {
      'kubb:plugin:setup': _setup,
      'kubb:plugin:visit:start': _start,
      'kubb:plugin:visit:schema': _schema,
      'kubb:plugin:visit:operation': _operation,
      'kubb:plugin:visit:end': _end,
      ...configHooks
    } = hooks

    const ctx = this.getContext(plugin)
    const attribute = (error: unknown): undefined => {
      // An abort is the run being canceled, so it stops every listener.
      if (toError(error).name === 'AbortError') throw error
      const diagnostic = Diagnostics.fromExtension(error, { kind: 'plugin', extension: plugin })
      // Inside a build the failure counts against this plugin only, as a visit hook failure does, so
      // the other plugins still run and their files are still written. Outside a build it is thrown.
      if (Diagnostics.report(diagnostic)) return undefined
      throw new Diagnostics.Error(diagnostic)
    }
    const wrapped = Object.fromEntries(
      Object.entries(configHooks).map(([name, hook]) => [
        name,
        hook &&
          ((...args: Array<unknown>) => {
            const current = kubbContext.getStore() ?? ctx
            try {
              const result = withContext(current, () => (hook as (...args: Array<unknown>) => unknown).apply(current, [...args, ctx]))
              return result instanceof Promise ? result.catch(attribute) : result
            } catch (error) {
              return attribute(error)
            }
          }),
      ]),
    ) as typeof configHooks

    this.#unhooks.push(this.hooks.addHooks(wrapped))
  }

  /**
   * Runs each plugin's `setup` and `kubb:plugin:setup` handler, in plugin order, with a context scoped to that
   * plugin so `setOptions` targets its `NormalizedPlugin` entry. Called once from `run` before the plugin execution loop begins, so
   * plugins can configure their options before `buildStart`.
   */
  async setupHooks(): Promise<void> {
    for (const plugin of this.plugins.values()) {
      const setupHook = plugin.hooks?.['kubb:plugin:setup']
      if (!plugin.setup && !setupHook) continue

      const ctx: KubbPluginSetupContext = {
        config: this.config,
        document: this.input?.document ?? null,
        plugin: { name: plugin.name, meta: plugin.meta },
        options: plugin.options ?? {},
        setOptions: (opts) => {
          plugin.options = normalizePluginOptions({ ...plugin.options, ...opts }, plugin.name)
        },
        injectFile: (userFileNode) => {
          this.fileManager.add(ast.factory.createFile(userFileNode))
        },
        requirePlugin: ((name: string) => this.requirePlugin(name, { requiredBy: plugin.name })) as KubbPluginSetupContext['requirePlugin'],
        memo: this.memo,
      }

      try {
        // `this`, `ctx` and composables such as `setOptions()` read the same context, also after an `await` in setup.
        await withContext(ctx, async () => {
          // Returning the resolved options from `setup` is deprecated. Removed in Kubb v6.
          const returned = await plugin.setup?.call(ctx, ctx.options, ctx)
          const options = returned ?? plugin.options
          // Also when `setup` set nothing, so the hook and the next plugins read checked options with their defaults.
          if (plugin.setup) plugin.options = normalizePluginOptions(options, plugin.name)

          await setupHook?.call(ctx, ctx)
        })
      } catch (caughtError) {
        // Attributed to the plugin, so the run summary counts it as a failed plugin.
        throw new Diagnostics.Error(Diagnostics.fromExtension(caughtError, { kind: 'plugin', extension: plugin }))
      }
    }
  }

  /**
   * Runs the full plugin pipeline. Returns the diagnostics collected so far even
   * when an outer hook throws, since the orchestrator preserves partial state by capturing
   * the failure as a {@link Diagnostic} instead of propagating. Each plugin also
   * contributes a `timing` diagnostic for the run summary.
   */
  async run(): Promise<{ diagnostics: Array<Diagnostic> }> {
    const { hooks, config, fileManager } = this
    const diagnostics: Array<Diagnostic> = []

    // Make `diagnostics` the active sink so deep code (adapter parse, generators) can
    // report into this run via `Diagnostics.report`.
    return Diagnostics.scope(
      (diagnostic) => diagnostics.push(diagnostic),
      async () => {
        try {
          this.options.signal?.throwIfAborted()
          reportBuildForm(config)
          const outputRoot = getOutputDir(config)

          // Parse the adapter source into `this.input`.
          await this.#parseInput()
          // Kit's resolver reads the shared-schema data from memo, so it has to be there before setup.
          this.memo.set('kubb:sharedSchemas', this.#shared)
          await this.setupHooks()

          // Normalize each plugin's options once setup hooks have run, so the generate loop always
          // sees a filled-in bag whether or not the plugin called `setOptions`.
          for (const plugin of this.plugins.values()) {
            this.options.signal?.throwIfAborted()
            plugin.options = normalizePluginOptions(plugin.options, plugin.name)
          }

          if (this.adapter && this.input) {
            const { meta, schemas, operations } = this.input.node
            const buildStartContext = this.#withFiles({
              config,
              adapter: this.adapter,
              meta,
              nodeCounts: { schemas: schemas.length, operations: operations.length },
              getPlugin: this.getPlugin.bind(this),
            })
            await hooks.callHook('kubb:build:start', buildStartContext)
          }

          const visitPlugins: Array<PluginRun> = []

          for (const plugin of this.plugins.values()) {
            const run: PluginRun = { plugin, context: this.getContext(plugin), elapsedMs: 0 }

            try {
              await timeHook(run, () => hooks.callHook('kubb:plugin:start', { plugin }))
            } catch (caughtError) {
              diagnostics.push(...(await this.#finishPlugin({ ...run, error: toError(caughtError) })))
              continue
            }

            if (hasVisitHooks(plugin)) {
              visitPlugins.push(run)
              continue
            }

            diagnostics.push(...(await this.#finishPlugin(run)))
          }

          // Walk every node through each plugin's visit hooks.
          diagnostics.push(...(await this.#walk(visitPlugins)))
          this.#inlineFiles()

          await hooks.callHook('kubb:plugins:end', this.#withFiles({ config }))

          // Write every generated file once, after post-processing (barrel etc.) has had its
          // chance to add more. Writing mid-generation measured no faster in practice, so a
          // single pass keeps the pipeline simpler.
          for (const cleanPath of this.options.cleanPaths ?? []) await config.storage.empty(cleanPath)

          await fileManager.write(fileManager.files, {
            storage: config.storage,
            parsers: config.parsers,
            lockfile: this.options.lockfile,
            signal: this.options.signal,
            cleaned: this.options.cleanPaths,
            shared: this.#shared,
            hooks,
            config,
          })

          const isSettled = await this.#settleAdapter()
          if (isSettled) await hooks.callHook('kubb:build:end', { files: this.fileManager.files, config, outputDir: outputRoot })

          return { diagnostics: Diagnostics.dedupe(this.#withoutIgnored(diagnostics)) }
        } catch (caughtError) {
          await this.#settleAdapter()
          diagnostics.push(Diagnostics.from(caughtError))
          return { diagnostics: Diagnostics.dedupe(this.#withoutIgnored(diagnostics)) }
        }
      },
    )
  }

  // Reports a rejection, always as an error, and returns `false` instead of throwing, since a failed build settles the adapter too.
  async #settleAdapter(): Promise<boolean> {
    if (!this.adapter?.settle) return true
    try {
      await this.adapter.settle()
      return true
    } catch (error) {
      Diagnostics.report({ ...Diagnostics.fromExtension(error, { kind: 'adapter', extension: this.adapter }), severity: 'error' })
      return false
    }
  }

  /**
   * Moves inline sources into the files that import them and drops the virtual files, before barrels
   * (`kubb:plugins:end`) and the write see them.
   */
  #inlineFiles(): void {
    const all = this.fileManager.files
    const parserOf = new Map(all.map((file) => [file.path, findParser({ parsers: this.config.parsers, file })]))
    const files: Array<FileNode> = []
    const virtual = new Set<string>()
    const problems: Array<{ path: string; message: string }> = []
    const add = (result: InlineResult) => {
      files.push(...result.files)
      for (const path of result.virtualPaths) virtual.add(path)
      problems.push(...result.problems)
    }

    for (const parser of new Set(parserOf.values())) {
      const inline = parser?.inline
      if (!parser || typeof inline !== 'function') continue

      const result = runParser(parser, () => inline.call(parser, all))
      // Several parsers can match a file, and only the selected one may rewrite it.
      const isOwn = ({ path }: { path: string }) => parserOf.get(path) === parser || result.virtualPaths.includes(path)
      add({ ...result, files: result.files.filter(isOwn), problems: result.problems.filter(isOwn) })
    }
    // Deprecated: a file whose parser's `inline` is an `InlineLanguage` object goes through the shared resolver, with the
    // virtual files it reads. Removed in Kubb v6, with `languageOf` below.
    const legacy = all.filter((file) => virtual.has(file.path) || typeof parserOf.get(file.path)?.inline !== 'function')
    add(ast.file.inline(legacy, { language: (file) => languageOf(parserOf.get(file.path)) }))

    const virtualPaths = [...virtual]
    if (virtualPaths.length === 0) return

    this.fileManager.add(...files)
    this.fileManager.delete(...virtualPaths)
    // One diagnostic lists every problem, so the summary shows them together.
    if (problems.length > 0) {
      Diagnostics.report({
        code: Diagnostics.code.inlineFailed,
        severity: 'error',
        message: problems.map(({ path, message }) => `${path}: ${message}`).join('\n'),
        help: 'Give every name the file imports an inline definition, register a parser with inline support for its extension, or stop marking the source as inline.',
      })
    }
  }

  /**
   * Widens `extra` with the files present at emit time and a bound `upsertFile`, the shape every
   * file-carrying hook context shares. Building it here in one place keeps the `files` and
   * `upsertFile` keys from being dropped by a stray spread at the call site.
   */
  #withFiles<T extends object>(extra: T): T & { files: Array<FileNode>; upsertFile: (...files: Array<FileNode>) => Array<FileNode> } {
    return {
      ...extra,
      files: this.fileManager.files,
      upsertFile: (...files: Array<FileNode>) => this.fileManager.upsert(...files),
    }
  }

  async #finishPlugin({
    plugin,
    elapsedMs,
    error,
    crashSite,
  }: Pick<PluginRun, 'plugin' | 'elapsedMs'> & {
    error?: Error
    crashSite?: CrashSite
  }): Promise<Array<Diagnostic>> {
    // Rounded here and not per hook call, so many short calls still add up.
    const duration = Math.round(elapsedMs * 100) / 100
    await this.hooks.callHook('kubb:plugin:end', this.#withFiles({ plugin, duration, success: !error, ...(error ? { error } : {}), config: this.config }))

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

  /**
   * Walks schemas and operations through every plugin's visit hooks. The walk is node-outer: each
   * node goes to every plugin in dependency order, schemas before operations, so file output stays
   * deterministic across runs.
   *
   * A failing plugin is dropped from the remaining walk and contributes an error diagnostic, without
   * aborting the other plugins. `kubb:plugin:end` and each plugin's `timing` diagnostic fire in
   * dependency order once the walk finishes, driving the CLI's `Plugins N/M` counter.
   *
   * When `this.input` is `null`, every entry still gets a `kubb:plugin:end` so post-plugin
   * listeners (the barrel writer and friends) complete.
   */
  async #walk(entries: Array<PluginRun>): Promise<Array<Diagnostic>> {
    const diagnostics: Array<Diagnostic> = []

    if (entries.length === 0) return diagnostics

    if (!this.input) {
      for (const entry of entries) diagnostics.push(...(await this.#finishPlugin(entry)))
      return diagnostics
    }

    const { schemas, operations } = this.input.node
    const states = entries.map((entry) => ({
      ...entry,
      hooks: entry.plugin.hooks ?? {},
      error: null as Error | null,
      // The node a hook crashed on, so the diagnostic can name it.
      crashSite: undefined as CrashSite | undefined,
    }))

    for (const state of states) {
      try {
        await timeHook(state, () => withContext(state.context, (ctx) => state.hooks['kubb:plugin:visit:start']?.call(ctx, ctx)))
      } catch (caughtError) {
        state.error = toError(caughtError)
      }
    }

    const visit = async (node: SchemaNode | OperationNode, call: (state: (typeof states)[number]) => unknown) => {
      for (const state of states) {
        if (state.error) continue
        try {
          await timeHook(state, () => call(state))
        } catch (caughtError) {
          state.error = toError(caughtError)
          state.crashSite = getCrashSite(node)
        }
      }
    }
    for (const node of schemas) await visit(node, (state) => withContext(state.context, (ctx) => state.hooks['kubb:plugin:visit:schema']?.call(ctx, node, ctx)))
    for (const node of operations)
      await visit(node, (state) => withContext(state.context, (ctx) => state.hooks['kubb:plugin:visit:operation']?.call(ctx, node, ctx)))

    for (const state of states) {
      if (state.error) continue
      try {
        await timeHook(state, () => withContext(state.context, (ctx) => state.hooks['kubb:plugin:visit:end']?.call(ctx, ctx)))
      } catch (caughtError) {
        state.error = toError(caughtError)
      }
    }

    // Close out every plugin in dependency order, so `kubb:plugin:end` and the timing diagnostics
    // still count up in plugin order for the CLI's `Plugins N/M` line.
    for (const { plugin, elapsedMs, error, crashSite } of states) {
      diagnostics.push(...(await this.#finishPlugin({ plugin, elapsedMs, error: error ?? undefined, crashSite })))
    }

    return diagnostics
  }

  /**
   * Removes every listener the driver added. Listeners attached directly to `hooks` from outside
   * the driver survive. Called at the end of a build to prevent leaks across repeated builds.
   *
   * @internal
   */
  dispose(): void {
    for (const unhook of this.#unhooks) unhook()
    this.#unhooks.length = 0
    // Release the FileNode cache and parsed adapter graph so memory is reclaimed
    // between builds. The returned `BuildOutput.files` array still references any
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
   * Returns the plugin's visit context, created once per plugin and shared by its bus hooks and the walk.
   */
  getContext<TOptions extends PluginType>(plugin: NormalizedPlugin<TOptions>): PluginVisitContext<TOptions> {
    const key = plugin as NormalizedPlugin
    return storeMemo(this.#contexts, key, () => this.#createContext(key)) as unknown as PluginVisitContext<TOptions>
  }

  /** Drops the non-error problems whose code `config.diagnostics.ignore` lists. */
  #withoutIgnored(diagnostics: Array<Diagnostic>): Array<Diagnostic> {
    const ignore = new Set<string>(this.config.diagnostics?.ignore)
    if (!ignore.size) return diagnostics
    return diagnostics.filter((diagnostic) => !Diagnostics.isProblem(diagnostic) || diagnostic.severity === 'error' || !ignore.has(diagnostic.code))
  }

  #createContext<TOptions extends PluginType>(plugin: NormalizedPlugin<TOptions>): PluginVisitContext<TOptions> {
    const driver = this

    // Collect into the active build only. The host renders each collected diagnostic once after the
    // build (the CLI via `Diagnostics.emit`, the Studio runner via its post-build loop), so emitting a live
    // `kubb:error`/`kubb:warn`/`kubb:info` here would render it twice.
    const report = (diagnostic: Omit<ProblemDiagnostic, 'plugin'>): void => {
      Diagnostics.report({ ...diagnostic, plugin: plugin.name })
    }

    return {
      config: driver.config,
      signal: driver.options.signal,
      get root(): string {
        return getOutputDir(driver.config)
      },
      hooks: driver.hooks,
      plugin,
      getPlugin: driver.getPlugin.bind(driver),
      // Close over the owning plugin so a missing dependency error names who required it.
      requirePlugin: ((name: string) => driver.requirePlugin(name, { requiredBy: plugin.name })) as PluginVisitContext<TOptions>['requirePlugin'],
      memo: driver.memo,
      driver,
      addFile: async (...files: Array<FileNode>) => {
        driver.fileManager.add(...files)
      },
      upsertFile: async (...files: Array<FileNode>) => {
        driver.fileManager.upsert(...files)
      },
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
      dispatch: (options) => driver.fileManager.dispatch(options),
      get adapter(): Adapter {
        // Generators only read `adapter` during AST hooks, which run after the
        // adapter is set, so it is guaranteed defined at read time.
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
    }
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

  /**
   * Returns the resolver a plugin stored with kit's `setResolver`. Published plugins still call it through `ctx.driver`.
   *
   * @deprecated Use `ctx.getResolver(pluginName)` in a template or a hook of a `kubb/kit` plugin. Removed in Kubb v6.
   */
  getResolver(pluginName: string): unknown {
    // Must match `slot.resolver` in packages/kit/src/composables.ts, which writes this key.
    const key = `${pluginName}:resolver`
    if (this.memo.has(key)) return this.memo.get(key)

    throw new Diagnostics.Error({
      code: Diagnostics.code.movedToKit,
      severity: 'error',
      message: `\`driver.getResolver\` moved to @kubb/kit, and plugin "${pluginName}" has no resolver set with \`setResolver\`.`,
      help: `Call \`ctx.getResolver('${pluginName}')\` in a template or a hook of a plugin defined with \`kubb/kit\`.`,
    })
  }
}

/**
 * @deprecated Use `Driver` instead. Removed in Kubb v6.
 */
export const KubbDriver = Driver
/**
 * @deprecated Use `Driver` instead. Removed in Kubb v6.
 */
export type KubbDriver = Driver

/** The `KUBB_PLUGIN_NOT_FOUND` error `requirePlugin` throws, naming the plugin that needed it. */
export function pluginNotFoundError({ pluginName, requiredBy }: { pluginName: string; requiredBy?: string }): DiagnosticError {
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

// The deprecated `InlineLanguage` members of a parser's `inline`, which an `inline` hook may also carry. Removed in Kubb v6.
function languageOf(parser: Parser | undefined): InlineLanguage | undefined {
  const inline = parser?.inline
  if (!inline || !('replaceIdentifiers' in inline)) return undefined
  return inline as InlineLanguage
}
