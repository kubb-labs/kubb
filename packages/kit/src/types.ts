import type { PossiblePromise } from '@internals/utils'
import type { FileNode, OperationNode, OperationsNode, SchemaNode } from '@kubb/ast'
import type { PluginType as CorePluginType, PluginName, PluginVisitContext, ResolvePluginOptions } from '@kubb/core'
import type { FileOptions, FileTarget } from './file.ts'
import type { From, SourceOptions, SourceResolver } from './from.ts'
import type { Resolver } from './resolver/resolver.ts'

/**
 * Core's plugin type plus the resolver and printer that kit's generators receive.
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
  /** Resolver that generators receive as `ctx.resolver`, the `resolver` that `setup` returns. Define it with `createResolver`. */
  TResolver = Resolver,
  /** Printer that generators receive as `ctx.printer`, built by the `printer` that `setup` returns. */
  TPrinter = unknown,
> = CorePluginType<TName, TOptions, TResolvedOptions> & {
  resolver: TResolver
  printer?: TPrinter
}

// A plugin type that names no resolver, such as one typed with core's `PluginType`, gets the default resolver.
export type ResolverOf<T> = T extends { resolver: infer TResolver } ? (unknown extends TResolver ? Resolver : TResolver) : Resolver

/**

 * The resolver a plugin name or a provided name reads.

 */
export type ResolverFor<TName> = TName extends ProvideName ? Extract<Kubb.ProvideRegistry[TName], Resolver> : ResolverOf<ResolvePluginOptions<TName>>

/**
 * The context of every hook but `kubb:plugin:setup`: core's visit context plus `getResolver`.
 */
export type KitVisitContext<TOptions extends CorePluginType = CorePluginType> = PluginVisitContext<TOptions> & {
  /**
   * Get a resolver by plugin name or provided name, typed via `Kubb.PluginRegistry` and `Kubb.ProvideRegistry`. A name that is
   * neither fails with `KUBB_PLUGIN_NOT_FOUND`.
   */
  getResolver<TName extends PluginName | ProvideName>(name: TName): ResolverFor<TName>
}

/**
 * Context a printer factory receives: the visit context plus the plugin's resolver, its resolved options and `from`.
 */
export type PrinterContext<TOptions extends PluginType = PluginType> = KitVisitContext<TOptions> & {
  /** The current plugin's resolver: the one `setup` returned, or the default resolver. */
  resolver: TOptions['resolver']
  /** Resolved options after exclude/include/override filtering. */
  options: TOptions['resolvedOptions']
  /**
   * Another plugin's resolver, whose name members return the name plus the import from that plugin's file.
   * `source` is a plugin name, or a provided name such as `'types'` that reads the plugin that offers it in `provides`. Without `source`, it wraps the current plugin's resolver. A `source` that is neither fails with `KUBB_PLUGIN_NOT_FOUND`. The first argument of a name member picks the file:
   * - an operation node: the plugin's file for that operation
   * - a schema node, `{ name }` or a schema name: the plugin's file for that schema, when the document has that schema
   *
   * The plugin's resolver decides the file's name through `file.name`, so callers pass only the node.
   * A node the plugin's `include` or `exclude` rules leave out gets no import.
   *
   * It keeps working after the factory returned, so a printer can call it in its handlers.
   *
   * @example
   * `ctx.from('plugin-ts').resolver.name('Pet') // { name: 'Pet', import: { name: ['Pet'], path } }`
   */
  from<TSource extends PluginName | ProvideName = never>(
    source?: TSource,
  ): From<SourceResolver<TSource, Extract<TOptions['resolver'], Resolver>>, SourceOptions<TSource, TOptions['resolvedOptions']>>
}

/**
 * Builds the plugin's printer from a `PrinterContext`. Return it as `printer` from `setup`.
 */
export type PrinterFactory<TOptions extends PluginType = PluginType> = (ctx: PrinterContext<TOptions>) => Exclude<TOptions['printer'], undefined>

/**
 * The context `render` gets as its second argument: the printer context plus the built printer and `file`.
 */
export type TemplateContext<TOptions extends PluginType = PluginType> = PrinterContext<TOptions> & {
  /** The printer from the plugin's `printer` factory, or `undefined` without one. */
  printer: Exclude<TOptions['printer'], undefined>
  /**
   * The `<File>` props for the file the plugin writes `node` to, with the banner and footer from its `output`.
   *
   * @example
   * `<File {...ctx.file(node)}>…</File>`
   */
  file(node: SchemaNode | OperationNode, options?: FileOptions): FileTarget
}

/** The node kind a template writes files for: each schema, each operation, or all operations once. */
export type TemplateKind = 'Schema' | 'Operation' | 'Operations'

/** The node a template's `render` gets for each {@link TemplateKind}. */
export type TemplateNode = { Schema: SchemaNode; Operation: OperationNode; Operations: OperationsNode }

/** JSX, a `FileNode`, `Array<FileNode>`, or `null` to skip the node. */
export type TemplateResult<TElement = unknown> = PossiblePromise<TElement | FileNode | Array<FileNode> | undefined | null>

/** Writes the files for one node kind. `kind` types the node `render` gets. */
export type Template<TOptions extends PluginType = PluginType, TElement = unknown> = {
  [K in TemplateKind]: TemplateOf<K, TOptions, TElement>
}[TemplateKind]

/** A {@link Template} of one kind. */
export type TemplateOf<TKind extends TemplateKind, TOptions extends PluginType = PluginType, TElement = unknown> = {
  kind: TKind
  render(node: TemplateNode[TKind], ctx: TemplateContext<TOptions>): TemplateResult<TElement>
} & ThisType<TemplateContext<TOptions>>

/**

 * A name in `Kubb.ProvideRegistry`, such as `'types'`.

 */
export type ProvideName = keyof Kubb.ProvideRegistry

declare global {
  namespace Kubb {
    /**
     * Resolvers a plugin can offer in `provides` under a name, such as `types: ResolverTs`, for `ctx.from(name)` to read.
     */
    interface ProvideRegistry {}
    /**
     * Events kit fires on the shared hooks bus while a plugin defined with its `defineExtension` walks the input.
     * They fire only when the config has an adapter, since without one no walk occurs. Each fires only for a plugin with generators of its kind.
     */
    interface KubbHooksRegistry {
      /**
       * Fires for each schema node the plugin keeps, after its `schema` generators ran.
       *
       * @deprecated Return `templates` from `setup`. Removed in Kubb v6.
       */
      'kubb:generate:schema': [node: SchemaNode, ctx: TemplateContext]
      /**
       * Fires for each operation node the plugin keeps, after its `operation` generators ran.
       *
       * @deprecated Return `templates` from `setup`. Removed in Kubb v6.
       */
      'kubb:generate:operation': [node: OperationNode, ctx: TemplateContext]
      /**
       * Fires once after the walk, after the `operations` generators ran with every kept operation.
       *
       * @deprecated Return `templates` from `setup`. Removed in Kubb v6.
       */
      'kubb:generate:operations': [nodes: Array<OperationNode>, ctx: TemplateContext]
    }
    interface MemoRegistry {
      /** File base names by extension and then name, set by `resolverCasedFile`. */
      'kubb:fileBaseNames': Map<string, Map<string, FileNode['baseName']>>
    }
  }
}
