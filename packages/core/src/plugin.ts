import path from 'node:path'
import type { LiteralUnion, PossiblePromise } from '@internals/utils'
import type { FileNode, HttpMethod, InputMeta, OperationNode, SchemaNode, UserFileNode } from '@kubb/ast'
import type { Adapter } from './adapter.ts'
import type { ProblemDiagnostic } from './diagnostics.ts'
import type { ExtensionDependencies, ExtensionDependencyRecord, ExtensionFactory, ExtensionMeta, ExtensionNamed } from './extension.ts'
import { Diagnostics } from './diagnostics.ts'
import type { Memo } from './memo.ts'
import type { Config } from './types.ts'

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
 * Document metadata extended with per-file context, passed to a `banner`/`footer` function.
 *
 * @example Skip a directive on barrels
 * `banner: (meta) => meta.isBarrel ? '' : "'use server'"`
 */
export type BannerMeta = InputMeta & {
  /**
   * Full output path of the file being generated.
   */
  filePath: string
  /**
   * File name only, e.g. `'stocks.ts'`.
   */
  baseName: string
  /**
   * `true` for `index.ts` re-export barrels.
   */
  isBarrel: boolean
}

/**
 * Barrel export strategy.
 *
 * - `'all'` generates `export * from '...'` for every file
 * - `'named'` generates `export { name1, name2 } from '...'` using each file's named exports
 */
export type BarrelType = 'all' | 'named'

/**
 * Barrel configuration at the plugin level.
 * Supports nested barrel generation in subdirectories.
 *
 * @example
 * ```ts
 * barrel: { type: 'named' }  // single barrel with named exports
 * barrel: { type: 'all', nested: true }  // hierarchical barrels with wildcard exports
 * barrel: { type: 'named', nested: true }  // hierarchical barrels with named exports
 * barrel: { type: 'named', namespace: true }  // also export subdirectories as named namespaces
 * barrel: false  // no barrel generated (default)
 * ```
 */
export type PluginBarrelConfig = {
  /**
   * Export strategy for the plugin's barrel files.
   * - `'all'` wildcard exports: `export * from './file'`
   * - `'named'` explicit exports: `export { x, y } from './file'`
   */
  type: BarrelType
  /**
   * Generate an `index.ts` in every sub-directory, each re-exporting only what's directly inside it.
   * Creates a hierarchical barrel structure instead of flat exports from the root.
   */
  nested?: boolean
  /**
   * Add a named namespace export for each immediate subdirectory, alongside its standalone exports.
   * Enables nested barrels. Names use the PascalCase directory name, prefixed with `_`
   * when empty or starting with a digit. Use `group.name` to name services such as `PetService`.
   * Needs its own `output.path`: a plugin writing to the output root gets a warning and no namespaces.
   *
   * @example
   * ```ts
   * barrel: { type: 'named', namespace: true }
   * // export * as PetService from './petService/index.ts'
   * ```
   */
  namespace?: boolean
}

/**
 * Barrel configuration at the root config level: the export strategy only, since the root barrel is never nested.
 */
export type BarrelConfig = Pick<PluginBarrelConfig, 'type'>

/**
 * How a plugin consolidates its generated code into files.
 * - `'file'` writes everything into a single file.
 * - `'directory'` writes one file per operation or schema under `path`.
 */
export type OutputMode = 'directory' | 'file'

/**
 * Output configuration shared by every plugin.
 *
 * @example One file per schema or operation
 * ```ts
 * const output: Output = { path: 'types', banner: '// Generated, do not edit.' }
 * ```
 *
 * @example A single file
 * ```ts
 * const output: Output = { path: 'types.ts' }
 * ```
 */
export type Output = {
  /**
   * Directory where the plugin writes its generated code, resolved against the global
   * `output.path` set on `defineConfig`. With `mode: 'file'`, this is the full output file
   * path and must include the extension (e.g. `'types.ts'`, `'models.py'`).
   */
  path: string
  /**
   * How generated code is consolidated into files.
   * - `'file'` writes everything into a single file. The `path` must include the file extension.
   * - `'directory'` writes one file per operation or schema under `path`.
   *
   * Defaults to `'file'` when `path` carries an extension and `'directory'` when it does not.
   */
  mode?: OutputMode
  /**
   * Text prepended to every generated file. Useful for license headers,
   * lint disables, or `@ts-nocheck` directives.
   *
   * A string is applied to every file (including barrels).
   * Pass a function to compute the banner from the file's `BannerMeta` document metadata
   * plus per-file context (`isBarrel`, `filePath`, `baseName`), so you can
   * skip the banner on specific files.
   *
   * @example Add a directive to source files but not to barrels
   * `banner: (meta) => meta.isBarrel ? '' : "'use server'"`
   */
  banner?: string | ((meta: BannerMeta) => string)
  /**
   * Text appended at the end of every generated file. Mirror of `banner`.
   * Pass a function to compute the footer from the file's `BannerMeta`.
   */
  footer?: string | ((meta: BannerMeta) => string)
  /**
   * Barrel configuration for this plugin's output.
   * Set to `{ type: 'named' | 'all' }` to opt this plugin into a barrel. Set to `false`
   * (the default) to disable barrel generation for this plugin entirely, which also
   * excludes the plugin's files from the root barrel.
   *
   * Falls back to `config.output.barrel` when omitted.
   *
   * @default false
   */
  barrel?: PluginBarrelConfig | false
}

/**
 * Groups generated files into subdirectories based on an OpenAPI tag or path
 * segment.
 *
 * @example
 * ```ts
 * const group: Group = { type: 'tag', name: ({ group }) => `${group}Controller` }
 * ```
 */
export type Group = {
  /**
   * Property used to assign each operation to a group.
   * - `'tag'` uses the first tag (`operation.getTags().at(0)?.name`), nested in the folders of its `parent` tags.
   * - `'path'` uses the first segment of the operation's URL.
   */
  type: 'tag' | 'path'
  /**
   * Returns the subdirectory name for `group`: the tag for `tag` groups, or the full URL path, such as
   * `/pet/{petId}`, for `path` groups. Defaults to the camelCased tag, or the camelCased first path segment.
   */
  name?: (context: { group: string }) => string
}

/**
 * Couples `output.mode` with the plugin's `group` option at the type level.
 * - An explicit `mode: 'file'` forbids `group` (a single file has nothing to group).
 * - Omitting `mode`, or setting it to `'directory'`, allows an optional `group`.
 *
 * `mode` is normally inferred from `output.path` (an extension means `'file'`, anything
 * else `'directory'`), so `group` rarely needs `mode` spelled out alongside it. Set
 * `mode: 'directory'` explicitly only to override that inference, such as a directory
 * name that carries a dot (`path: 'clients.v2'`).
 *
 * Intersect into a plugin's `Options` type instead of declaring `output` and
 * `group` directly, since `mode` lives inside `output` while `group` is its sibling.
 * The generic keeps a plugin's extended `Output` shape intact.
 *
 * @example
 * ```ts
 * export type Options = OutputOptions & {
 *   exclude?: Array<Filter>
 * }
 * ```
 */
export type OutputOptions<TOutput extends Output = Output> =
  | {
      output?: TOutput & { mode?: 'directory' }
      group?: Group
    }
  | {
      output?: TOutput & { mode: 'file' }
      group?: never
    }

/**
 * Merges the `output.mode` default into the output config and validates the combination.
 * Throws `KUBB_INVALID_PLUGIN_OPTIONS` when `mode: 'file'` is paired with a `group` option,
 * since a single-file output has nothing to group.
 *
 * An omitted `mode` follows the shape of `path`: an extension means a single file, anything
 * else is a directory. Plugin defaults such as `path: 'types'` name a directory, so they
 * generate without the caller spelling out `mode`.
 */
export function normalizeOutput({ output, group, pluginName }: { output: Output; group?: Group | null; pluginName: string }): Output {
  const mode = output.mode ?? (path.extname(output.path) ? 'file' : 'directory')

  if (mode === 'file' && group) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.invalidPluginOptions,
      severity: 'error',
      message: `Plugin "${pluginName}" resolves \`output.mode\` to 'file' but also configures a \`group\` option.`,
      help: "A single-file output has nothing to group. Remove the `group` option, give `output.path` an extensionless directory name, or set `output.mode: 'directory'` explicitly.",
      location: { kind: 'config' },
      plugin: pluginName,
    })
  }

  return { ...output, mode }
}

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
  exclude?: Array<Filter>
  /** Restrict generation to operations matching at least one entry in the list. */
  include?: Array<Filter>
  /** Apply a different options object to operations matching a pattern. */
  override?: Array<Override<TResolvedOptions>>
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
export interface ResolvedPluginOptions<TResolvedOptions> {
  output: Output
  exclude: Array<Filter>
  include: Array<Filter> | undefined
  override: Array<Override<TResolvedOptions>>
  group: Group | null
}

export type PluginType<
  /**
   * Unique plugin name.
   */
  TName extends string = string,
  /**
   * User-facing plugin options.
   */
  TOptions extends object = object,
  /**
   * Plugin options after defaults are applied.
   */
  TResolvedOptions extends object = TOptions,
> = {
  name: TName
  options: TOptions
  resolvedOptions: TResolvedOptions
}

/**
 * What the `setup` of a plugin gets as its second argument. It only reads. A plugin sets its options, files,
 * visitor and `finalize` by returning a {@link PluginSetupResult}.
 */
export type KubbPluginSetupContext<TFactory extends PluginType = PluginType> = {
  /** Returns a plugin this one needs, or fails the run with `KUBB_PLUGIN_NOT_FOUND` when the config lacks it. */
  requirePlugin<TName extends PluginName>(name: TName): Plugin<ResolvePluginOptions<TName>>
  /**
   * Returns a value computed once per build and shared by every plugin, like `ctx.memo` in a generator.
   */
  memo: Memo
  /**
   * The name and meta of the plugin being set up.
   */
  plugin: Pick<NormalizedPlugin, 'name' | 'meta'>
  /**
   * The resolved build configuration at setup time.
   */
  config: Config
  /**
   * The source document the adapter parsed for this build, such as the bundled OpenAPI document, or `null` without an adapter.
   * An adapter can return any format, so check the shape before you use it.
   */
  document: unknown
  /**
   * The plugin's user-provided options.
   */
  options: TFactory['options']
}

/**
 * Context the driver passes to a plugin's visitor for the whole walk, and to its `finalize`.
 * `@kubb/kit` adds the resolver and per-node options on top of it for templates.
 */
export type PluginVisitContext<TOptions extends PluginType = PluginType> = {
  /** Stops cooperative generation work at the next safe checkpoint. */
  signal?: AbortSignal
  /** The resolved Kubb config for this build, including `root`, `input`, `output`, and the full plugin list. */
  config: Config
  /**
   * Absolute path to the build's output directory: `config.output.path` resolved against `config.root`.
   * It is the same for every plugin. A plugin's own `output.path` is relative to it.
   */
  root: string
  /** Get a plugin by name, typed via `Kubb.PluginRegistry` when registered. */
  getPlugin<TName extends PluginName>(name: TName): Plugin<ResolvePluginOptions<TName>> | undefined
  /** Get a plugin by name, throws an error if not found. */
  requirePlugin<TName extends PluginName>(name: TName): Plugin<ResolvePluginOptions<TName>>
  /** Every plugin of the build, in the order they run, each with its resolved options. */
  plugins: ReadonlyArray<NormalizedPlugin>
  /**
   * The file at `path` as the build holds it now, such as one an earlier plugin wrote.
   */
  getFile: (path: string) => FileNode | undefined
  /** The current plugin instance. */
  plugin: Plugin<TOptions> & { name: string; meta: ExtensionMeta }
  /**
   * Report a warning. Collected as a `warning` diagnostic attributed to the current
   * plugin. It surfaces in the run summary but does not fail the build. Pass `options` to set
   * the `code`, the `help` text, or the source `location`.
   *
   * @example
   * `ctx.warn('Enum has no values', { help: 'Add values to the enum.', location: { kind: 'schema', pointer: '#/components/schemas/Status' } })`
   */
  warn: (message: string, options?: Partial<Pick<ProblemDiagnostic, 'code' | 'help' | 'location'>>) => void
  /**
   * Report an error. Collected as an `error` diagnostic attributed to the current
   * plugin, which fails the build. A `Diagnostics.Error` keeps its own code, help, and location.
   * Pass `options` to set them for a plain message or error.
   */
  error: (error: string | Error, options?: Partial<Pick<ProblemDiagnostic, 'code' | 'help' | 'location'>>) => void
  /**
   * Report an informational message. Collected as an `info` diagnostic attributed to
   * the current plugin. Pass `options` to set the `code`, the `help` text, or the source `location`.
   */
  info: (message: string, options?: Partial<Pick<ProblemDiagnostic, 'code' | 'help' | 'location'>>) => void
  /**
   * The configured adapter, or `null` in the `finalize` of a config without one. The walk only runs with an adapter.
   */
  adapter: Adapter | null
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
   * Cache for the whole build, shared by every plugin, where `resolver.memo` is one plugin. Prefix a
   * key with the plugin name unless every plugin wants the same value, and name the node for
   * node-derived work, such as `plugin-ts:imports:${node.operationId}`.
   */
  memo: Memo
}

/**
 * A node the driver hands to a {@link PluginVisitor}. An adapter for another format adds its own node kinds here instead
 * of changing `SchemaNode` or `OperationNode`, and a visitor skips the kinds it does not know.
 */
export type PluginVisitNode = SchemaNode | OperationNode

/**
 * What a plugin does while the driver walks the input. The driver calls it for that plugin only: `start`, then `visit`
 * for every schema and every operation, then `end`. The files a step returns are added to the build, and a file merges
 * into a file that has the same path.
 *
 * @example
 * ```ts
 * const visitor: PluginVisitor = {
 *   visit(node, ctx) {
 *     if (node.kind === 'Schema') ctx.info(`Read ${node.name}`)
 *   },
 * }
 * ```
 */
export type PluginVisitor = {
  /**
   * Runs once, before the first node. Every plugin starts before any plugin gets a node.
   */
  start?(ctx: PluginVisitContext): PossiblePromise<ReadonlyArray<FileNode> | void>
  /**
   * Runs for each node. Read `node.kind` to tell a schema from an operation. Each node reaches every plugin, in plugin
   * order, before the walk moves on.
   */
  visit?(node: PluginVisitNode, ctx: PluginVisitContext): PossiblePromise<ReadonlyArray<FileNode> | void>
  /**
   * Runs once, after the last node.
   */
  end?(ctx: PluginVisitContext): PossiblePromise<ReadonlyArray<FileNode> | void>
}

/**
 * What the `setup` of a plugin returns. Every field is optional, and a `setup` that returns nothing keeps the user's
 * options. Any other key fails the run with `KUBB_INVALID_PLUGIN_OPTIONS`.
 *
 * @example
 * ```ts
 * setup({ output = { path: 'docs' } }) {
 *   return { options: { output }, files: [readme] }
 * }
 * ```
 */
export type PluginSetupResult<TResolvedOptions extends object = object> = {
  /**
   * The resolved options, merged onto the user's options.
   */
  options?: TResolvedOptions
  /**
   * Files to write as they are, outside the walk. Set `copy` to an absolute path to write a copy of that file.
   */
  files?: ReadonlyArray<UserFileNode>
  /**
   * Called while the driver walks the input. Without an adapter there is no input, so only `files` are written.
   */
  visitor?: PluginVisitor
  /**
   * Runs once, after every plugin finished its walk and before the files are written, also without an adapter. Takes
   * every file of the build and returns the files to add, such as an index of what the other plugins wrote. A returned
   * file merges into a file that has the same path. Plugins finalize in plugin order, and a plugin that failed before
   * does not finalize.
   *
   * @example
   * ```ts
   * finalize(files) {
   *   return [createIndexFile(files)]
   * }
   * ```
   */
  finalize?(files: ReadonlyArray<FileNode>, ctx: PluginVisitContext): PossiblePromise<ReadonlyArray<UserFileNode> | void>
}

/**
 * A plugin object produced by `defineExtension`.
 */
export type Plugin<TFactory extends PluginType = PluginType> = ExtensionNamed & {
  /**
   * Plugins this one builds on. They run first when the config has them. An array only orders
   * plugins. A record also fails the run when a required entry is missing or out of range.
   */
  dependencies?: Array<PluginName> | ExtensionDependencies<TFactory['options']>
  /**
   * The options passed by the user when calling the plugin factory.
   */
  options?: TFactory['options']
  /**
   * Runs once per build, in plugin order, before the walk. Takes the user's options and returns the plugin's
   * {@link PluginSetupResult}: its resolved options, its files, its visitor and its `finalize`.
   */
  setup?(options: TFactory['options'], ctx: KubbPluginSetupContext<TFactory>): PossiblePromise<PluginSetupResult<TFactory['resolvedOptions']> | void>
}

/**
 * The object passed to `defineExtension` with `kind: 'plugin'`.
 */
export type PluginDefinition<TFactory extends PluginType = PluginType> = Pick<Plugin<TFactory>, 'dependencies' | 'setup'> & {
  meta: ExtensionMeta<TFactory['name']>
}

/**
 * The function `defineExtension` returns for a plugin. Call it with user options to get a `Plugin`.
 */
export type PluginFactory<TFactory extends PluginType = PluginType> = ExtensionFactory<'plugin', TFactory['options'], Plugin<TFactory>, TFactory['name']>

/**
 * Normalized plugin after setup, with runtime fields populated. Internal only. Plugins use the
 * public `Plugin` type.
 *
 * @internal
 */
export type NormalizedPlugin<TOptions extends PluginType = PluginType> = Plugin<TOptions> & {
  name: string
  meta: ExtensionMeta
  dependencies?: Array<PluginName> | ExtensionDependencyRecord
  options: TOptions['resolvedOptions'] & {
    output: Output
    include?: Array<Filter>
    exclude: Array<Filter>
    override: Array<Override<TOptions['resolvedOptions']>>
  }
  /**
   * The visitor its `setup` returned, kept for this build.
   */
  visitor?: PluginVisitor
  /**
   * The `finalize` its `setup` returned, kept for this build.
   */
  finalize?: PluginSetupResult['finalize']
}
