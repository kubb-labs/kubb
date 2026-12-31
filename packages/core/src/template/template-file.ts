import type { FileNode, OperationNode, SchemaNode } from '@kubb/ast'
import type { GenerationState } from './generation-state.ts'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import type { Filter, Override, PluginName, TemplateContext } from '../extension/plugin.ts'
import type { Group, Output } from '../extension/plugin-output.ts'
import type { Resolver } from '../resolver/resolver.ts'
import type { Resolved, WalkState } from './template-walk.ts'

export type FileContext = Pick<TemplateContext, 'config' | 'meta' | 'schemas' | 'root' | 'resolver' | 'options' | 'getResolver' | 'requirePlugin' | 'plugin'>

/**
 * What `ctx.file(node, options)` takes to write another file than the node's default one.
 *
 * @example
 * ```ts
 * ctx.file(node, { name: `${node.operationId}Mock`, extname: '.tsx' })
 * ```
 */
export type FileOptions = {
  /**
   * The name before the resolver applies its casing.
   *
   * @default the resolver's `file.name`, else the schema's `name` or the operation's `operationId`
   */
  name?: string | undefined
  /**
   * Another plugin whose resolver, `output` and `group` to use, such as `'plugin-ts'` for its types.
   */
  plugin?: PluginName | undefined
  /**
   * The file extension.
   *
   * @default '.ts'
   */
  extname?: FileNode['extname'] | undefined
}

/**
 * The `<File>` props for one generated file: its location plus the banner and footer from the resolver.
 */
export type FileTarget = Pick<FileNode, 'baseName' | 'path' | 'meta'> & {
  banner: string | undefined
  footer: string | undefined
}

export type Location = { root: string; output: Output; group: Group | undefined }

export type LocationOptions = {
  output: Output
  group?: Group | undefined
  exclude?: Array<Filter> | undefined
  include?: Array<Filter> | undefined
  override?: Array<Override<LocationOptions>> | undefined
}

export type SchemaContext = Pick<FileContext, 'plugin' | 'schemas'>

/**
 * The document's schemas by name.
 */
export function documentSchemas({ generation, ctx }: { generation: GenerationState; ctx: Pick<SchemaContext, 'schemas'> }): ReadonlyMap<string, SchemaNode> {
  generation.schemasByName ??= new Map(ctx.schemas.flatMap((schema) => (schema.name ? [[schema.name, schema] as const] : [])))
  return generation.schemasByName
}

function indexSchemas(schemas: WalkState['schemas']): NonNullable<WalkState['walked']> {
  const document = new Map<SchemaNode | string, Resolved<SchemaNode>>()
  const renamed = new Map<string, Resolved<SchemaNode>>()
  for (const [node, resolved] of schemas) {
    if (resolved instanceof Error) continue
    const { name } = resolved.transformedNode
    document.set(node, resolved)
    if (node.name) document.set(node.name, resolved)
    if (name) renamed.set(name, resolved)
  }

  return { document, renamed }
}

/**
 * The schema a plugin writes for `schema`, after its macros, and the options it uses, as its walk decided them before the
 * first template ran. `'left-out'` for a schema of the document that the walk left out. `undefined` when the walk does not
 * know the schema, when the plugin writes no schemas, or when its walk failed or did not start yet.
 *
 * A plugin reads its own schemas by their name after its macros. Other plugins see the document, so for them the name in
 * the document comes first.
 */
export function walkedSchema({
  generation,
  ctx,
  plugin,
  schema,
}: {
  generation: GenerationState
  ctx: SchemaContext
  plugin: string
  schema: SchemaNode | string
}): Resolved<SchemaNode> | 'left-out' | undefined {
  const state = generation.plugins.get(plugin)?.walk
  if (!state?.templates.Schema.length || state.failed) return undefined

  state.walked ??= indexSchemas(state.schemas)
  const { document, renamed } = state.walked
  const name = typeof schema === 'string' ? schema : (schema.name ?? '')
  const byNode = typeof schema === 'string' ? undefined : document.get(schema)
  const byOwnName = plugin === ctx.plugin.name ? renamed.get(name) : undefined
  const found = byNode ?? byOwnName ?? document.get(name)
  if (found) return found

  return documentSchemas({ generation, ctx }).has(name) ? 'left-out' : renamed.get(name)
}

/**
 * A plugin's options for `node` after its `include`, `exclude` and `override` rules, or `undefined` when the rules leave `node` out.
 */
export function resolvePluginOptions({
  generation,
  ctx,
  node,
  plugin,
}: {
  generation: GenerationState
  ctx: FileContext
  node: SchemaNode | OperationNode
  plugin: PluginName
}): LocationOptions | undefined {
  if (node.kind === 'Schema' && node.name) {
    const walked = walkedSchema({ generation, ctx, plugin, schema: node })
    if (walked !== undefined) return walked === 'left-out' ? undefined : walked.options
  }

  const base = baseOptions(ctx, plugin)
  return ctx.getResolver(plugin).default.options(node, { options: base, exclude: base.exclude, include: base.include, override: base.override })
}

// The options of `plugin` before its override rules.
function baseOptions(ctx: FileContext, plugin: PluginName): LocationOptions {
  return ctx.requirePlugin(plugin).options
}

function toLocation({
  generation,
  ctx,
  node,
  plugin,
  pluginOptions,
  resolver,
}: {
  generation: GenerationState
  ctx: FileContext
  node: SchemaNode | OperationNode
  plugin: PluginName | undefined
  pluginOptions?: LocationOptions | undefined
  resolver?: Resolver | undefined
}): { resolver: Resolver; location: Location } {
  if (!plugin) {
    const own: LocationOptions = ctx.options
    return { resolver: ctx.resolver, location: { root: ctx.root, output: own.output, group: own.group } }
  }

  // The target plugin's generators see its options after its override rules, so its files follow them too.
  const { output, group } = pluginOptions ?? resolvePluginOptions({ generation, ctx, node, plugin }) ?? baseOptions(ctx, plugin)
  return { resolver: resolver ?? ctx.getResolver(plugin), location: { root: ctx.root, output, group } }
}

/**
 * An operation's file, with an `Operation` suffix while it matches a schema file in the same location, ignoring case.
 */
function operationFile({
  generation,
  ctx,
  node,
  resolver,
  location,
  name,
  extname,
  suffix,
}: {
  generation: GenerationState
  ctx: FileContext
  node: OperationNode
  resolver: Resolver
  location: Location
  name: string
  extname: FileNode['extname']
  suffix: boolean
}): FileNode {
  const entry = (fileName: string) => ({ name: fileName, extname, tag: node.tags[0] ?? 'default', path: node.path, ...location })
  const first = resolver.file(entry(name))
  if (!suffix) return first

  const { output, group } = location
  // Keyed by the resolver itself: a provided resolver shares its plugin name with the plugin's own, but can name files differently.
  let byResolver = generation.schemaPaths.get(extname)
  if (!byResolver) {
    byResolver = new WeakMap()
    generation.schemaPaths.set(extname, byResolver)
  }
  let byOutput = byResolver.get(resolver)
  if (!byOutput) {
    byOutput = new WeakMap()
    byResolver.set(resolver, byOutput)
  }
  let byGroup = byOutput.get(output)
  if (!byGroup) {
    byGroup = new Map()
    byOutput.set(output, byGroup)
  }
  let schemaPaths = byGroup.get(group)
  if (!schemaPaths) {
    // Named the way `resolveLocation` names a schema file.
    schemaPaths = new Set(
      ctx.schemas.flatMap((schema) => {
        const schemaName = resolver.fileName(schema) ?? schema.name
        return schemaName ? [resolver.file({ name: schemaName, extname, ...location }).path.toLowerCase()] : []
      }),
    )
    byGroup.set(group, schemaPaths)
  }
  const withSuffix = (file: FileNode, nextName: string): FileNode => {
    if (!schemaPaths.has(file.path.toLowerCase())) return file
    const candidate = resolver.file(entry(nextName))
    // A single-file output holds every declaration on purpose, so a new name changes nothing.
    if (candidate.path === file.path) return file
    return withSuffix(candidate, `${nextName}Operation`)
  }

  return withSuffix(first, `${name}Operation`)
}

// A plugin without schema templates writes no schema file for an operation file to clash with.
function writesSchemaFiles({ generation, pluginName }: { generation: GenerationState; pluginName: string }): boolean {
  const templates = generation.plugins.get(pluginName)?.templates
  return !templates?.length || templates.some((template) => template.kind === 'Schema')
}

/**
 * The file a plugin writes `node` to, with the resolver and location it comes from. `exportName` is the name being imported,
 * which the resolver's `file.name` reads for a plugin that writes several files per node.
 */
export function resolveLocation({
  generation,
  ctx,
  node,
  options = {},
  pluginOptions,
  resolver: targetResolver,
}: {
  generation: GenerationState
  ctx: FileContext
  node: SchemaNode | OperationNode
  options?: (FileOptions & { exportName?: string | undefined }) | undefined
  /**
   * The target plugin's options for `node`, when the caller already has them.
   */
  pluginOptions?: LocationOptions | undefined
  /**
   * The resolver that names the file, such as a provided one, instead of the target plugin's own.
   */
  resolver?: Resolver | undefined
}): { resolver: Resolver; location: Location; file: FileNode } {
  const { extname = '.ts' } = options
  const { resolver, location } = toLocation({ generation, ctx, node, plugin: options.plugin, pluginOptions, resolver: targetResolver })
  const suffix = writesSchemaFiles({ generation, pluginName: options.plugin ?? ctx.plugin.name })
  const name = options.name ?? resolver.fileName(node, options.exportName) ?? (node.kind === 'Operation' ? node.operationId : node.name)
  if (!name) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.pluginFailed,
      severity: 'error',
      plugin: resolver.pluginName,
      message: '`ctx.file()` needs a named schema or a `name` option.',
      help: 'Pass `name` for an inline schema, such as `ctx.file(node, { name: "petBody" })`.',
    })
  }

  const file =
    node.kind === 'Operation'
      ? operationFile({ generation, ctx, node, resolver, location, name, extname, suffix })
      : resolver.file({ name, extname, ...location })
  return { resolver, location, file }
}

/**
 * The function behind `ctx.file`.
 */
export function resolveFile({
  generation,
  ctx,
  node,
  options,
}: {
  generation: GenerationState
  ctx: FileContext
  node: SchemaNode | OperationNode
  options?: FileOptions | undefined
}): FileTarget {
  const { resolver, location, file: resolved } = resolveLocation({ generation, ctx, node, options })
  const fileContext = { output: location.output, config: ctx.config, file: { path: resolved.path, baseName: resolved.baseName } }

  return {
    baseName: resolved.baseName,
    path: resolved.path,
    meta: resolved.meta,
    banner: resolver.default.banner(ctx.meta, fileContext),
    footer: resolver.default.footer(ctx.meta, fileContext),
  }
}
