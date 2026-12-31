import { isRecord } from '@internals/utils'
import { ast, type ImportNode, type OperationNode, type SchemaNode } from '@kubb/ast'
import { type GenerationState, providedResolver } from './generation-state.ts'
import { documentSchemas, type FileContext, type LocationOptions, resolveLocation, resolvePluginOptions, walkedSchema } from './template-file.ts'
import type { PluginName, ProvideName, ResolvePluginOptions, ResolverFor } from '../extension/plugin.ts'
import type { Resolver } from '../resolver/resolver.ts'

/**
 * A name from a plugin's resolver, with the import that brings it into scope. It prints as the name, so it works in a template string too.
 */
export type RefName = {
  readonly name: string
  /**
   * `undefined` when the first argument names no generated file: no node, an unknown schema name, or a node the plugin's rules leave out.
   * A schema that the current plugin leaves out itself keeps its import, since another run can write that file.
   */
  readonly import: ImportNode | undefined
  toString(): string
}

// Each string a member can return comes back as a `RefName`. Other results, such as `undefined`, keep their type.
export type RefResult<R> = R extends string ? RefName : R

// Only plain objects are wrapped, so arrays, Maps, Sets and class instances keep their type, as at runtime.
export type RefMember<T> = T extends (...args: infer A) => infer R
  ? [Extract<R, string>] extends [never]
    ? T
    : (...args: A) => RefResult<R>
  : T extends ReadonlyArray<unknown> | ReadonlyMap<unknown, unknown> | ReadonlySet<unknown> | Date | RegExp
    ? T
    : T extends object
      ? { [K in keyof T]: RefMember<T[K]> }
      : T

/**
 * A plugin's resolver whose name members return a `RefName` instead of a string.
 */
export type FromResolver<T extends Resolver = Resolver> = RefMember<Omit<T, keyof Resolver>> & {
  name(name: string): RefName
}

/**
 * What `ctx.from(source)` returns: the wrapped resolver, `ref` for names that no resolver member returns, and `options` for the options behind a file.
 */
export type From<T extends Resolver = Resolver, TOptions = object> = {
  resolver: FromResolver<T>
  /**
   * `name` with the import from the plugin's file for `node`, for a name that no resolver member returns.
   */
  ref(node: SchemaNode | OperationNode, name: string): RefName
  /**
   * The options the plugin writes `node` with, after its `include`, `exclude` and `override` rules, or `undefined` when the rules leave `node` out.
   * A schema can also be its name, and a name the document does not have gives `undefined`. For a `$ref`, pass `ast.ref.getName(node)`.
   * An operation is matched as you pass it, before the plugin's macros.
   *
   * @example
   * `ctx.from('plugin-ts').options('PetStatus')?.enum`
   */
  options(node: SchemaNode | OperationNode | string): TOptions | undefined
}

/**
 * The resolver type `ctx.from(source)` wraps. Without `source`, it is `TCurrent`: `ctx.from` passes the current plugin's resolver.
 */
export type SourceResolver<TSource, TCurrent extends Resolver = Resolver> = [TSource] extends [never] ? TCurrent : ResolverFor<TSource>

/**
 * The options type `ctx.from(source)` reads. A provided name does not say which plugin provides it, so its options are untyped.
 */
export type SourceOptions<TSource, TCurrent = object> = [TSource] extends [never]
  ? TCurrent
  : TSource extends ProvideName
    ? object
    : ResolvePluginOptions<TSource>['resolvedOptions']

const skipped = new Set(['pluginName', 'default', 'fileName'])

// Only an identifier can be imported, so other strings a member returns, such as a description, get no import.
const identifier = /^[A-Za-z_$][\w$]*$/

// Resolver namespaces are plain objects. A Map, Set or class instance stays as it is.
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype
}

// The current plugin names its own schemas as they are after its macros, and another plugin's as they are in the document.
function toSchema({ generation, ctx, plugin, name }: { generation: GenerationState; ctx: FileContext; plugin: string; name: string }): SchemaNode | undefined {
  const own = plugin === ctx.plugin.name ? walkedSchema({ generation, ctx, plugin, schema: name }) : undefined

  return (own === 'left-out' ? undefined : own?.transformedNode) ?? documentSchemas({ generation, ctx }).get(name)
}

function toNode({
  generation,
  ctx,
  plugin,
  arg,
}: {
  generation: GenerationState
  ctx: FileContext
  plugin: string
  arg: unknown
}): SchemaNode | OperationNode | undefined {
  if (typeof arg === 'string') return toSchema({ generation, ctx, plugin, name: arg })
  if (!isRecord(arg)) return undefined
  if (arg.kind === 'Operation') return arg as unknown as OperationNode
  return (arg.kind === undefined || arg.kind === 'Schema') && typeof arg.name === 'string' ? toSchema({ generation, ctx, plugin, name: arg.name }) : undefined
}

/**
 * The function behind `ctx.from`.
 */
export function resolveFrom<TSource extends PluginName | ProvideName = never>({
  generation,
  ctx,
  source,
}: {
  generation: GenerationState
  ctx: FileContext
  source?: TSource | undefined
}): From<SourceResolver<TSource>, SourceOptions<TSource>> {
  const provided = source === undefined ? undefined : providedResolver({ generation, name: source })
  // A source nothing provides must be a plugin in the config, so a missing one fails here with `KUBB_PLUGIN_NOT_FOUND`.
  if (source !== undefined && !provided) ctx.requirePlugin(source)
  const resolver = (provided ?? ctx.getResolver(source ?? ctx.plugin.name)) as Resolver & Record<string, unknown>
  const pluginName = provided ? resolver.pluginName : (source ?? ctx.plugin.name)
  const { generatedPaths } = generation
  const readOptions = (node: SchemaNode | OperationNode): LocationOptions | undefined => {
    const nodeOptions = resolvePluginOptions({ generation, ctx, node, plugin: pluginName })
    if (nodeOptions || node.kind !== 'Schema' || pluginName !== ctx.plugin.name) return nodeOptions
    // Another run can write a schema that the current plugin leaves out, so its import stays, where an `override` puts the file.
    const base: LocationOptions = ctx.requirePlugin(pluginName).options
    // A copy, since the schema's cached result for `base` is `undefined`.
    return ctx.getResolver(pluginName).default.options(node, { options: { ...base }, override: base.override })
  }
  const toRefName = (name: string, node: SchemaNode | OperationNode | undefined): RefName => {
    const nodeOptions = node && readOptions(node)
    if (!node || !nodeOptions) return { name, import: undefined, toString: () => name }
    const { path } = resolveLocation({ generation, ctx, node, options: { plugin: pluginName, exportName: name }, pluginOptions: nodeOptions, resolver }).file
    generatedPaths.add(path)
    return { name, import: ast.factory.createImport({ names: [{ name, space: 'value' }], path }), toString: () => name }
  }
  const wrapValue = (value: unknown, self: object): unknown => {
    if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([key, member]) => [key, wrapValue(member, value)]))
    if (typeof value !== 'function') return value
    return (...args: Array<unknown>) => {
      const result = value.apply(self, args)
      if (typeof result !== 'string') return result
      return toRefName(result, identifier.test(result) ? toNode({ generation, ctx, plugin: pluginName, arg: args[0] }) : undefined)
    }
  }

  const wrapped: Record<string, unknown> = {
    ...Object.fromEntries(Object.entries(resolver).flatMap(([key, value]) => (skipped.has(key) ? [] : [[key, wrapValue(value, resolver)]]))),
    name: (name: string) => toRefName(resolver.name(name), toNode({ generation, ctx, plugin: pluginName, arg: name })),
  }
  return {
    resolver: wrapped as FromResolver<SourceResolver<TSource>>,
    ref: (node, name) => toRefName(name, node),
    options: (node) => {
      const walked = typeof node === 'string' ? walkedSchema({ generation, ctx, plugin: pluginName, schema: node }) : undefined
      if (walked !== undefined) return (walked === 'left-out' ? undefined : walked.options) as SourceOptions<TSource> | undefined
      const target = typeof node === 'string' ? toNode({ generation, ctx, plugin: pluginName, arg: node }) : node
      return (target && resolvePluginOptions({ generation, ctx, node: target, plugin: pluginName })) as SourceOptions<TSource> | undefined
    },
  }
}
