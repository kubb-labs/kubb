import type { FileNode, InputMeta, Node, OperationNode, SchemaNode } from '@kubb/ast'
import type { Group, Output } from '../extension/plugin-output.ts'
import type { Config } from '../config/config.ts'
import type { ResolveOptionsContext } from './filter-options.ts'
import type { Resolver } from './resolver.ts'

/** The built-in resolution machinery exposed on every resolver as `resolver.default`. */
export type ResolverDefault = {
  /** Built-in camelCase casing for a generated identifier. */
  name(name: string): string
  options<TOptions>(node: Node, context: ResolveOptionsContext<TOptions>): TOptions | undefined
  path(options: ResolvePathOptions): string
  file(options: ResolveFileOptions): FileNode
  banner(meta: InputMeta | undefined, context: ResolveBannerContext): string | undefined
  footer(meta: InputMeta | undefined, context: ResolveBannerContext): string | undefined
}

/** The name request for `resolver.default.path`: a `baseName` plus the optional `tag`/`path` that grouping keys off. */
export type ResolverPathParams = Omit<ResolverFileParams, 'name' | 'extname'> & {
  baseName: FileNode['baseName']
}

/** Options for `resolver.default.path`: the name request (`baseName`, `tag`, `path`) plus where the output goes (`root`, `output`, `group`). */
export type ResolvePathOptions = ResolverPathParams & {
  /** Absolute directory the plugin's `output.path` is resolved against. Generators pass `ctx.root`, the config's output directory. */
  root: string
  /** Active output config; `output.path` is the base directory. */
  output: Output
  /** Optional grouping strategy applied to `tag` (tag grouping) or `path` (path grouping). */
  group?: Group | undefined
}

/**
 * The file request for `resolver.file` and `resolver.default.file`: the `name` and `extname` plus the optional
 * `tag`/`path` that grouping keys off.
 */
export type ResolverFileParams = {
  name: string
  extname: FileNode['extname']
  /** Tag value used when `group.type === 'tag'`. */
  tag?: string | undefined
  /** Path value used when `group.type === 'path'`. */
  path?: string | undefined
}

/**
 * Options for `resolver.file` and `resolver.default.file`: the file request (`name`, `extname`, `tag`, `path`) plus where
 * the output goes (`root`, `output`, `group`).
 *
 * @example
 * ```ts
 * ctx.resolver.file({ name: 'index', extname: '.ts', root: ctx.root, output: ctx.options.output })
 * ```
 */
export type ResolveFileOptions = ResolverFileParams & {
  root: string
  output: Output
  group?: Group | undefined
}

/**
 * The `file` field of a resolver: decides what a generated file is called and, optionally, where
 * it lives. This is how a resolver renames or relocates its files.
 *
 * @example Suffix every generated file
 * ```ts
 * file: {
 *   baseName({ name, extname }) {
 *     return `${name}Faker${extname}`
 *   },
 * }
 * ```
 *
 * @example Own the full path
 * ```ts
 * file: {
 *   path({ baseName, output }) {
 *     return `${output.path}/mocks/${baseName}`
 *   },
 * }
 * ```
 */
export type ResolverFile = {
  /**
   * A node's file name before casing. `exportName` is the name being imported, for a plugin with several files per node. `undefined` keeps the default.
   */
  name?(this: Resolver, node: SchemaNode | OperationNode, exportName?: string): string | undefined
  /** Builds the file's complete base name, extension included, from the identifier and the target `extname`. */
  baseName?(this: Resolver, params: Pick<ResolverFileParams, 'name' | 'extname'>): FileNode['baseName']
  /** Returns the file's complete path, resolved against the root output directory (`config.output.path`). It bypasses the plugin's `output.path` and `group`, and may not escape the output directory. */
  path?(this: Resolver, params: ResolverFilePathParams): string
}

/** The argument to a resolver's `file.path`: the resolved `baseName` (what `file.baseName` produced, with the extension already appended) and the active `output`. */
export type ResolverFilePathParams = {
  baseName: FileNode['baseName']
  output: Output
}

/** Per-file context describing the file a banner/footer is being resolved for, so a `banner`/`footer` function can branch on the file kind (e.g. skip a `'use server'` directive on re-export files). */
export type ResolveBannerFile = {
  /** Full output path of the file being generated. */
  path: string
  /** File name only, e.g. `'stocks.ts'`. */
  baseName: string
  /** `true` for `index.ts` re-export barrels. */
  isBarrel?: boolean | undefined
}

/** Context passed to `resolver.default.banner` and `resolver.default.footer`. */
export type ResolveBannerContext = {
  output?: Pick<Output, 'banner' | 'footer'> | undefined
  config: Config
  file?: ResolveBannerFile | undefined
}

/** Raw resolver fields passed to `createResolver` or patched through `Resolver.merge`. `default` is the built-in machinery and is not user-settable. */
export type ResolverBuildOptions = {
  pluginName: string
  name?: ((name: string) => string) | undefined
  file?: ResolverFile | undefined
  /** The absolute `shared.path` and the shared schemas this generation defines, set by `Generation` so `file` places them under it. */
  shared?: { path: string; schemas: Array<string> } | undefined
}

/**
 * What {@link Resolver.resolveName} takes. Reuse the declaration's key when resolving its references.
 *
 * @example
 * ```ts
 * resolver.resolveName({ key: ['schema', 'Pet'], name: 'Pet' }) // 'Pet'
 * resolver.resolveName({ key: ['schema', 'pet'], name: 'Pet' }) // 'Pet2'
 * resolver.resolveName({ key: ['schema', 'Pet'], name: 'Pet' }) // 'Pet', the same declaration
 * ```
 */
export type ResolveNameOptions = {
  key: string | ReadonlyArray<string | undefined>
  name: string
  /** Compares emitted identifiers while returning raw names. Return several names when one declaration emits more than one identifier. */
  normalize?: ((name: string) => string | ReadonlyArray<string>) | undefined
  /**
   * `'file'` dedupes file names apart from identifiers, so a file and the hook it holds can share a name.
   *
   * @default 'name'
   */
  scope?: 'name' | 'file' | undefined
}

/**
 * Partial resolver fields accepted by `Resolver.merge` and the `resolver` that `setup` returns. Namespaces are partial, so
 * a patch can replace one method and keep the rest.
 *
 * @example
 * ```ts
 * const patch: ResolverPatch = {
 *   name(name) {
 *     return `${this.default.name(name)}Schema`
 *   },
 * }
 * ```
 */
export type ResolverPatch<T extends Resolver = Resolver> = {
  [K in keyof Omit<T, keyof Resolver>]?: T[K] extends (...args: Array<never>) => unknown ? T[K] : Partial<T[K]>
} & {
  name?: T['name'] | undefined
  file?: ResolverFile | undefined
} & ThisType<T>

/** One resolver or patch. Merge a list of them with `Resolver.merge`. */
export type ResolverInput<T extends Resolver = Resolver> = ResolverPatch<T> | T

/**
 * Brand for a resolver's build options, owned by `@kubb/kit`. The key keeps its `@kubb/core` name for older copies.
 */
export const resolverOptions: unique symbol = Symbol.for('@kubb/core/resolver/options')
