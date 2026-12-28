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

/** Context a printer factory receives: core's visit context plus the plugin's resolver and its resolved options. */
export type PrinterContext<TOptions extends PluginType = PluginType> = PluginVisitContext<TOptions> & {
  /**
   * Get a resolver by plugin name or provided name, typed via `Kubb.PluginRegistry` and `Kubb.ProvideRegistry`.
   */
  getResolver<TName extends PluginName | ProvideName>(name: TName): ResolverFor<TName>
  /** The current plugin's resolver: the one `setup` returned, or the default resolver. */
  resolver: TOptions['resolver']
  /** Resolved options after exclude/include/override filtering. */
  options: TOptions['resolvedOptions']
}

/** Builds the plugin's printer from a `PrinterContext`, which is also its `this` and `useKubb()`. Return it as `printer` from `setup`. */
export type PrinterFactory<TOptions extends PluginType = PluginType> = (ctx: PrinterContext<TOptions>) => Exclude<TOptions['printer'], undefined>

/** The context `render` gets as its second argument, as `this` and as `useKubb()`: the printer context plus the built printer. */
export type TemplateContext<TOptions extends PluginType = PluginType> = PrinterContext<TOptions> & {
  /** The printer from the plugin's `printer` factory, or `undefined` without one. */
  printer: Exclude<TOptions['printer'], undefined>
  /**
   * The `<File>` props for the file `node` is written to. See the `file` composable.
   */
  file(node: SchemaNode | OperationNode, options?: FileOptions): FileTarget
  /**
   * Another plugin's resolver, with each name's import. See the `from` composable.
   */
  from<TSource extends PluginName | ProvideName = never>(
    source?: TSource,
  ): From<SourceResolver<TSource, Extract<TOptions['resolver'], Resolver>>, SourceOptions<TSource, TOptions['resolvedOptions']>>
}

/** The node kind a template writes files for: each schema, each operation, or all operations once. */
export type TemplateKind = 'Schema' | 'Operation' | 'Operations'

/** The node a template's `render` gets for each {@link TemplateKind}. */
export type TemplateNode = { Schema: SchemaNode; Operation: OperationNode; Operations: OperationsNode }

/** Renderer elements such as JSX, a `FileNode`, `Array<FileNode>`, or `null` to skip the node. */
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
     * Resolvers a plugin can offer in `provides` under a name, such as `types: ResolverTs`, for `from(name)` to read.
     */
    interface ProvideRegistry {}
    /**
     * Events kit fires on the shared hooks bus while a plugin defined with its `defineExtension` walks the input.
     * They fire only when the config has an adapter, since without one no walk occurs. Each fires only for a plugin with generators of its kind.
     */
    interface KubbHooksRegistry {
      /** Fires for each schema node the plugin keeps, after its `schema` generators ran. */
      'kubb:generate:schema': [node: SchemaNode, ctx: TemplateContext]
      /** Fires for each operation node the plugin keeps, after its `operation` generators ran. */
      'kubb:generate:operation': [node: OperationNode, ctx: TemplateContext]
      /** Fires once after the walk, after the `operations` generators ran with every kept operation. */
      'kubb:generate:operations': [nodes: Array<OperationNode>, ctx: TemplateContext]
    }
    interface MemoRegistry {
      /** File base names by extension and then name, set by `resolverCasedFile`. */
      'kubb:fileBaseNames': Map<string, Map<string, FileNode['baseName']>>
    }
  }
}
