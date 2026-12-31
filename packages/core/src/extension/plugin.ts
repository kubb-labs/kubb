import type { LiteralUnion, PossiblePromise } from '@internals/utils'
import type { FileNode, HttpMethod, InputMeta, Macro, OperationNode, OperationsNode, SchemaNode } from '@kubb/ast'
import type { Adapter } from './adapter.ts'
import type { ProblemDiagnostic } from '../diagnostics/diagnostics.ts'
import type { ExtensionDependencies, ExtensionDependencyRecord, ExtensionFactory, ExtensionMeta, ExtensionNamed } from './extension.ts'
import type { Memo } from '../run/memo.ts'
import type { Config } from '../config/config.ts'
import type { FileOptions, FileTarget } from '../template/template-file.ts'
import type { From, SourceOptions, SourceResolver } from '../template/template-from.ts'
import type { Resolver } from '../resolver/resolver.ts'
import type { Group, Output, OutputOptions } from './plugin-output.ts'
import type { PluginParts } from './plugin-setup.ts'
import type { WalkState } from '../template/template-walk.ts'

/**
 * A plugin name as accepted by `getPlugin`/`requirePlugin`/`getResolver`. Registered names from
 * `Kubb.PluginRegistry` autocomplete, and any other string is still allowed.
 */
export type PluginName = LiteralUnion<keyof Kubb.PluginRegistry>

/**
 * Resolves a plugin name to its `PluginType`. A name registered in `Kubb.PluginRegistry`
 * maps to its exact factory options, any other string falls back to the generic options.
 */
export type ResolvePluginOptions<TName> = TName extends keyof Kubb.PluginRegistry ? Kubb.PluginRegistry[TName] : PluginType

/**
 * Pattern filter on one operation or schema field: a literal string or a regex, matched case-sensitive.
 * `tag` matches any of an operation's OpenAPI `tags`, `operationId` its id, `path` its full URL path,
 * `contentType` a request body content type, and `schemaName` a `#/components/schemas` name.
 */
export type ByPattern<T extends 'tag' | 'operationId' | 'path' | 'schemaName' | 'contentType'> = {
  /**
   * Field to match: `'tag'`, `'operationId'`, `'path'`, `'schemaName'`, or `'contentType'`.
   */
  type: T
  /**
   * Literal value or regular expression the field must match.
   */
  pattern: string | RegExp
}

/**
 * Filter by OpenAPI `tags`.
 */
export type ByTag = ByPattern<'tag'>

/**
 * Filter by OpenAPI `operationId`.
 */
export type ByOperationId = ByPattern<'operationId'>

/**
 * Filter by OpenAPI `path` (URL endpoint), matched against the full path.
 */
export type ByPath = ByPattern<'path'>

export type ByMethod = {
  /**
   * Filter by HTTP method: `'GET'`, `'POST'`, `'PUT'`, `'PATCH'`, `'DELETE'`, `'HEAD'`, `'OPTIONS'`, `'TRACE'`, `'QUERY'`.
   */
  type: 'method'
  /**
   * HTTP method to match, as one of the `HttpMethod` values (`'GET'`, `'POST'`, `'PUT'`,
   * `'PATCH'`, `'DELETE'`, `'HEAD'`, `'OPTIONS'`, `'TRACE'`, `'QUERY'`) or a regex. Matching ignores
   * case, so `'get'` and `/get/` work too.
   */
  pattern: HttpMethod | RegExp
}

/**
 * Filter by schema component name in `#/components/schemas`.
 */
export type BySchemaName = ByPattern<'schemaName'>

/**
 * Filter by request content type, such as `'application/json'`.
 */
export type ByContentType = ByPattern<'contentType'>

export type ByExtension = {
  /** Filter operations by a vendor extension (`x-*` key) on the source operation. Does not apply to schemas. */
  type: 'extension'
  /** Extension key, including the `x-` prefix. */
  key: `x-${string}`
  /** Value the extension must strictly equal. When omitted, the key being present is enough. */
  value?: unknown
}

/**
 * Pattern filter for include, exclude, and override rules. Matches operations or schemas
 * by tag, operationId, path, method, content type, schema name, or vendor extension.
 * A node of another kind matches on the fields it has, so `tag` matches any node with `tags`.
 *
 * @example
 * ```ts
 * const exclude: Array<Filter> = [
 *   { type: 'tag', pattern: 'internal' },
 *   { type: 'path', pattern: /^\/admin/ },
 * ]
 * ```
 */
export type Filter = ByTag | ByOperationId | ByPath | ByMethod | ByContentType | BySchemaName | ByExtension

/**
 * Filter paired with a partial options object. When the filter matches, the
 * options are merged on top of the plugin defaults for that operation only.
 * Useful for "this one tag goes to a different folder" rules.
 *
 * Entries are evaluated top to bottom. The first matching entry wins.
 *
 * @example
 * ```ts
 * override: [
 *   {
 *     type: 'tag',
 *     pattern: 'admin',
 *     options: { output: { path: './src/gen/admin' } },
 *   },
 *   {
 *     type: 'operationId',
 *     pattern: 'listPets',
 *     options: { enumType: 'literal' },
 *   },
 * ]
 * ```
 */
export type Override<TOptions> = Filter & {
  options: Omit<Partial<TOptions>, 'override'>
}

/**
 * Options every generator plugin accepts. `TResolvedOptions` is the options object an `override` entry can set.
 *
 * @example
 * ```ts
 * export type Options = PluginOptions<ResolvedOptions> & {
 *   enumType?: 'literal' | 'const'
 * }
 * ```
 */
export type PluginOptions<TResolvedOptions> = OutputOptions & {
  /** Skip operations matching at least one entry in the list. */
  exclude?: Array<Filter> | undefined
  /** Restrict generation to operations matching at least one entry in the list. */
  include?: Array<Filter> | undefined
  /** Apply a different options object to operations matching a pattern. */
  override?: Array<Override<TResolvedOptions>> | undefined
}

/**
 * The `PluginOptions` keys after a plugin applies its defaults. An interface, so a plugin's `ResolvedOptions` can pass
 * itself as `TResolvedOptions`.
 *
 * @example
 * ```ts
 * export interface ResolvedOptions extends ResolvedPluginOptions<ResolvedOptions> {
 *   enumType: 'literal' | 'const'
 * }
 * ```
 */
export type ResolvedPluginOptions<TResolvedOptions> = {
  output: Output
  exclude: Array<Filter>
  include: Array<Filter> | undefined
  override: Array<Override<TResolvedOptions>>
  group: Group | undefined
}

/**
 * The type of a plugin: its name, its options, and the resolver and printer its templates receive.
 *
 * @example
 * `export type PluginTs = PluginType<'plugin-ts', Options, ResolvedOptions, ResolverTs, PrinterTs>`
 */
export type PluginType<
  /** Unique plugin name. */
  TName extends string = string,
  /** User-facing plugin options. */
  TOptions extends object = object,
  /** Plugin options after defaults are applied. */
  TResolvedOptions extends object = TOptions,
  /** Resolver that templates receive as `ctx.resolver`, the `resolver` that `setup` returns. Define it with `createResolver`. */
  TResolver = Resolver,
  /** Printer that templates receive as `ctx.printer`, built by the `printer` that `setup` returns. */
  TPrinter = unknown,
> = {
  name: TName
  options: TOptions
  resolvedOptions: TResolvedOptions
  resolver: TResolver
  printer?: TPrinter | undefined
}

// A plugin type whose resolver is not typed gets the default resolver.
export type ResolverOf<T> = T extends { resolver: infer TResolver } ? (unknown extends TResolver ? Resolver : TResolver) : Resolver

/**
 * A name in `Kubb.ProvideRegistry`, such as `'types'`. A plugin adds its own name to the registry.
 *
 * @example
 * ```ts
 * declare global {
 *   namespace Kubb {
 *     interface ProvideRegistry {
 *       types: ResolverTs
 *     }
 *   }
 * }
 * ```
 */
export type ProvideName = keyof Kubb.ProvideRegistry

/**
 * The resolver a plugin name or a provided name reads.
 */
export type ResolverFor<TName> = TName extends ProvideName ? Extract<Kubb.ProvideRegistry[TName], Resolver> : ResolverOf<ResolvePluginOptions<TName>>

/**
 * What the `setup` of a plugin gets as its second argument. It only reads. A plugin sets its options, resolver,
 * templates and `finalize` by returning {@link PluginParts}.
 */
export type KubbPluginSetupContext<TFactory extends PluginType = PluginType> = {
  /** Returns a plugin this one needs, or fails the run with `KUBB_PLUGIN_NOT_FOUND` when the config lacks it. */
  requirePlugin: <TName extends PluginName>(name: TName) => Plugin<ResolvePluginOptions<TName>>
  /**
   * Returns a value computed once per generation and shared by every plugin, like `ctx.memo` in a template.
   */
  memo: Memo
  /**
   * The name and meta of the plugin being set up.
   */
  plugin: Pick<NormalizedPlugin, 'name' | 'meta'>
  /**
   * The resolved configuration at setup time.
   */
  config: Config
  /**
   * The source document the adapter parsed for this generation, such as the bundled OpenAPI document, or `undefined` without an adapter.
   * An adapter can return any format, so check the shape before you use it.
   */
  document: unknown
  /**
   * The plugin's user-provided options.
   */
  options: TFactory['options']
}

type Report = (message: string, options?: Partial<Pick<ProblemDiagnostic, 'code' | 'help' | 'location'>>) => void

/**
 * The one context a plugin gets after `setup`: the second argument of a template's `render`, of `finalize`, and, without
 * `printer`, of the plugin's printer factory.
 *
 * @example
 * ```ts
 * // A helper that several templates share.
 * function typePath(node: ast.OperationNode, ctx: TemplateContext): string {
 *   return ctx.file(node, { plugin: 'plugin-ts' }).path
 * }
 * ```
 */
export type TemplateContext<TOptions extends PluginType = PluginType> = {
  /** Stops cooperative generation work at the next safe checkpoint. */
  signal?: AbortSignal | undefined
  /** The resolved Kubb config for this generation, including `root`, `input`, `output`, and the full plugin list. */
  config: Config
  /**
   * Absolute path to the generation's output directory: `config.output.path` resolved against `config.root`.
   * It is the same for every plugin. A plugin's own `output.path` is relative to it.
   */
  root: string
  /** Get a plugin by name, typed via `Kubb.PluginRegistry` when registered. */
  getPlugin: <TName extends PluginName>(name: TName) => NormalizedPlugin<ResolvePluginOptions<TName>> | undefined
  /** Get a plugin by name, throws an error if not found. */
  requirePlugin: <TName extends PluginName>(name: TName) => NormalizedPlugin<ResolvePluginOptions<TName>>
  /** Every plugin of the generation, in the order they run, each with its resolved options. */
  plugins: ReadonlyArray<NormalizedPlugin>
  /**
   * The file at `path` as the generation holds it now, such as one an earlier plugin wrote.
   */
  getFile: (path: string) => FileNode | undefined
  /** The current plugin instance, with its resolved options. */
  plugin: NormalizedPlugin<TOptions>
  /**
   * Report a warning. Collected as a `warning` diagnostic attributed to the current
   * plugin. It surfaces in the run summary but does not fail the generation. Pass `options` to set
   * the `code`, the `help` text, or the source `location`.
   *
   * @example
   * `ctx.warn('Enum has no values', { help: 'Add values to the enum.', location: { kind: 'schema', pointer: '#/components/schemas/Status' } })`
   */
  warn: Report
  /**
   * Report an error. Collected as an `error` diagnostic attributed to the current
   * plugin, which fails the generation. A `Diagnostics.Error` keeps its own code, help, and location.
   * Pass `options` to set them for a plain message or error.
   */
  error: (error: string | Error, options?: Partial<Pick<ProblemDiagnostic, 'code' | 'help' | 'location'>>) => void
  /**
   * Report an informational message. Collected as an `info` diagnostic attributed to
   * the current plugin. Pass `options` to set the `code`, the `help` text, or the source `location`.
   */
  info: Report
  /**
   * The configured adapter. It is `undefined` only in the `finalize` of a config without one, where `finalize` types it so. The walk only runs with an adapter.
   */
  adapter: Adapter
  /**
   * Document metadata from the adapter: title, version, base URL, servers, and security schemes.
   * Derive schema indexes such as circular or enum names with `memo`.
   */
  meta: InputMeta
  /** Every schema in the spec, in the order the adapter returns them. Empty before the adapter parses the input. */
  schemas: ReadonlyArray<SchemaNode>
  /** Every operation in the spec, in the order the adapter returns them. Empty before the adapter parses the input. */
  operations: ReadonlyArray<OperationNode>
  /**
   * Cache for the whole generation, shared by every plugin, where `resolver.memo` is one plugin. Prefix a
   * key with the plugin name unless every plugin wants the same value, and name the node for
   * node-derived work, such as `plugin-ts:imports:${node.operationId}`.
   */
  memo: Memo
  /**
   * Get a resolver by plugin name or provided name, typed via `Kubb.PluginRegistry` and `Kubb.ProvideRegistry`. A name that is
   * neither fails with `KUBB_PLUGIN_NOT_FOUND`.
   */
  getResolver: <TName extends PluginName | ProvideName>(name: TName) => ResolverFor<TName>
  /** The current plugin's resolver: the one `setup` returned, or the default resolver. */
  resolver: TOptions['resolver']
  /** Resolved options after exclude/include/override filtering. In `finalize`, the plugin's options before those rules. */
  options: NormalizedPlugin<TOptions>['options']
  /**
   * Another plugin's resolver, whose name members return the name plus the import from that plugin's file.
   * `source` is a plugin name, or a provided name such as `'types'` that reads the plugin that offers it in `provides`. Without `source`, it wraps the current plugin's resolver. A `source` that is neither fails with `KUBB_PLUGIN_NOT_FOUND`. The first argument of a name member picks the file:
   * - an operation node: the plugin's file for that operation
   * - a schema node, `{ name }` or a schema name: the plugin's file for that schema, when the document has that schema
   *
   * The plugin's resolver decides the file's name through `file.name`, so callers pass only the node.
   * A node the plugin's `include` or `exclude` rules leave out gets no import.
   *
   * It keeps working after `render` returned, so a printer can call it in its handlers.
   *
   * @example
   * `ctx.from('plugin-ts').resolver.name('Pet') // { name: 'Pet', import: { names: [{ name: 'Pet' }], path } }`
   */
  from: <TSource extends PluginName | ProvideName = never>(
    source?: TSource,
  ) => From<SourceResolver<TSource, Extract<TOptions['resolver'], Resolver>>, SourceOptions<TSource, TOptions['resolvedOptions']>>
  /** The printer from the plugin's `printer` factory, or `undefined` without one. */
  printer: TOptions['printer'] | undefined
  /**
   * The `<File>` props for the file the plugin writes `node` to, with the banner and footer from its `output`.
   *
   * @example
   * `<File {...ctx.file(node)}>…</File>`
   */
  file(node: SchemaNode | OperationNode, options?: FileOptions): FileTarget
}

/**
 * What a printer factory receives: the {@link TemplateContext} before its `printer` is built.
 */
export type PrinterContext<TOptions extends PluginType = PluginType> = Omit<TemplateContext<TOptions>, 'printer'>

/**
 * Builds the plugin's printer from a `PrinterContext`. Return it as `printer` from `setup`.
 *
 * @example
 * ```ts
 * const printer: PrinterFactory<PluginExample> = (ctx) => printerExample({ strict: ctx.options.strict })
 * ```
 */
export type PrinterFactory<TOptions extends PluginType = PluginType> = (ctx: PrinterContext<TOptions>) => Exclude<TOptions['printer'], undefined>

/** The node kind a template writes files for: each schema, each operation, or all operations once. */
export type TemplateKind = 'Schema' | 'Operation' | 'Operations'

/** The node a template's `render` gets for each {@link TemplateKind}. */
export type TemplateNode = { Schema: SchemaNode; Operation: OperationNode; Operations: OperationsNode }

/** A renderer's element, a `FileNode`, `Array<FileNode>`, or `null` or `undefined` to skip the node. */
export type TemplateResult<TElement = unknown> = PossiblePromise<TElement | FileNode | Array<FileNode> | undefined | null>

/**
 * Writes the files for one node kind. `kind` types the node `render` gets. Define one with `defineTemplate`.
 *
 * @example
 * ```ts
 * const templates: Array<Template<PluginExample>> = [schemaTemplate, operationTemplate]
 * ```
 */
export type Template<TOptions extends PluginType = PluginType, TElement = unknown> = {
  [K in TemplateKind]: TemplateOf<K, TOptions, TElement>
}[TemplateKind]

/** A {@link Template} of one kind. */
export type TemplateOf<TKind extends TemplateKind, TOptions extends PluginType = PluginType, TElement = unknown> = {
  kind: TKind
  render(node: TemplateNode[TKind], ctx: TemplateContext<TOptions>): TemplateResult<TElement>
}

/**
 * Turns what a template returned into files, such as JSX through `@kubb/renderer-jsx`. Returns anything else as it is.
 */
export type TemplateRenderer = (output: unknown) => unknown

/**
 * A plugin object produced by `defineExtension`.
 */
export type Plugin<TFactory extends PluginType = PluginType> = ExtensionNamed & {
  /**
   * Plugins this one builds on. They run first when the config has them. An array only orders
   * plugins. A record also fails the run when a required entry is missing or out of range.
   */
  dependencies?: Array<PluginName> | ExtensionDependencies<TFactory['options']> | undefined
  /**
   * The options passed by the user when calling the plugin factory.
   */
  options?: TFactory['options'] | undefined
  /**
   * Runs once per generation, in plugin order, before the walk. Takes the user's options and returns the plugin's
   * {@link PluginParts}, which `setupPlugins` checks. Without a return, the plugin keeps the user's options.
   */
  // Method syntax keeps the parameters bivariant, so a `Plugin<PluginTs>` still fits `Config['plugins']`.
  setup?: { setup(options: TFactory['options'], ctx: KubbPluginSetupContext<TFactory>): PossiblePromise<unknown> }['setup'] | undefined
  /**
   * Renders what a template returned when it is not a file. `@kubb/kit` sets the JSX renderer here.
   */
  renderer?: TemplateRenderer | undefined
}

/**
 * The object passed to `defineExtension` with `kind: 'plugin'`.
 */
export type PluginDefinition<TFactory extends PluginType = PluginType> = Pick<Plugin<TFactory>, 'dependencies' | 'renderer'> & {
  meta: ExtensionMeta<TFactory['name']>
  /**
   * Runs once per generation, in plugin order. Takes the user's options and returns the plugin's {@link PluginParts}. Without
   * a return, the plugin keeps the user's options.
   */
  setup?: { setup(options: TFactory['options'], ctx: KubbPluginSetupContext<TFactory>): PossiblePromise<PluginParts<TFactory> | void> }['setup'] | undefined
}

/**
 * The function `defineExtension` returns for a plugin. Call it with user options to get a `Plugin`.
 */
export type PluginFactory<TFactory extends PluginType = PluginType> = ExtensionFactory<'plugin', TFactory['options'], Plugin<TFactory>, TFactory['name']>

/** A template as the generation stores it, with the name diagnostics show. */
export type RegisteredTemplate = {
  name: string
  kind: TemplateKind
  render: (node: TemplateNode[TemplateKind], ctx: TemplateContext) => TemplateResult
}

/**
 * Normalized plugin after setup, with runtime fields populated. Internal only. Plugins use the
 * public `Plugin` type.
 *
 * @internal
 */
export type NormalizedPlugin<TOptions extends PluginType = PluginType> = Plugin<TOptions> & {
  name: string
  meta: ExtensionMeta
  dependencies?: Array<PluginName> | ExtensionDependencyRecord | undefined
  options: TOptions['resolvedOptions'] & {
    output: Output
    include?: Array<Filter> | undefined
    exclude: Array<Filter>
    override: Array<Override<TOptions['resolvedOptions']>>
  }
  /**
   * The plugin's resolver: the one its `setup` returned over the default resolver. Set by `setup`, or by the first read.
   */
  resolver?: Resolver | undefined
  /** What `setup` returned, kept for this generation. */
  templates?: Array<RegisteredTemplate> | undefined
  macros?: Array<Macro> | undefined
  printer?: PrinterFactory | undefined
  finalize?: Exclude<PluginParts['finalize'], false | null | undefined> | undefined
  /** What the walk kept, set when the walk starts for a plugin with templates. */
  walk?: WalkState | undefined
}
