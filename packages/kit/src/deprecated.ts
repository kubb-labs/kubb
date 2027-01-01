import { createRenamer as utilsCreateRenamer, isSetupContext, type PossiblePromise, type memo as storeMemo, Renamer as UtilsRenamer } from '@internals/utils'
import { ast, type FileNode, type Macro, type OperationNode, type OperationsNode, type SchemaNode, type UserFileNode } from '@kubb/ast'
import {
  type AdapterFactory,
  type AdapterType,
  camelCase as camel,
  type Config,
  type createAdapter,
  Diagnostics,
  injectFile as coreInjectFile,
  isExtensionManifest as coreIsExtensionManifest,
  type KubbContext,
  kubbContext as coreKubbContext,
  type KubbPluginSetupContext,
  manifestProblems as coreManifestProblems,
  type Memo,
  memo as coreMemo,
  type MemoKey,
  type MemoValue,
  type NormalizedPlugin,
  pascalCase as pascal,
  type Plugin,
  type PluginName,
  type PluginType as CorePluginType,
  type RendererFactory,
  requirePlugin as coreRequirePlugin,
  type ResolvePluginOptions,
  setOptions as coreSetOptions,
  tryUseKubb as coreTryUseKubb,
  useConfig as coreUseConfig,
  useKubb as coreUseKubb,
  useOptions as coreUseOptions,
  withContext as coreWithContext,
} from '@kubb/core'
import { definePrinter } from './authoring.ts'
import {
  isFileResult,
  readResolver,
  type RegisteredTemplate,
  registerMacros,
  registerPrinter,
  registerProvided,
  registerResolver,
  registerTemplates,
  slot,
} from './composables.ts'
import { type FileContext, type FileOptions, type FileTarget, resolveFile } from './file.ts'
import { type From, resolveFrom, type SourceOptions, type SourceResolver } from './from.ts'
import { macroDedupeUnion } from './macros/macroDedupeUnion.ts'
import type { Resolver } from './resolver/resolver.ts'
import type { ResolverInput } from './resolver/types.ts'
import type { PluginType, PrinterFactory, ProvideName, ResolverFor, Template, TemplateContext, TemplateResult } from './types.ts'

/** @deprecated Use `casing.camel`. Removed in Kubb v6. */
export const camelCase = camel

/** @deprecated Use `casing.pascal`. Removed in Kubb v6. */
export const pascalCase = pascal

/** @deprecated Resolver names are unique in a file already. Keep your own `Set` for other names. Removed in Kubb v6. */
export const createRenamer = utilsCreateRenamer

/** @deprecated Resolver names are unique in a file already. Keep your own `Set` for other names. Removed in Kubb v6. */
export const Renamer = UtilsRenamer

/** @deprecated Resolver names are unique in a file already. Keep your own `Set` for other names. Removed in Kubb v6. */
export type Renamer = UtilsRenamer

/** @deprecated The Kubb CLI and the registry check a manifest. Removed in Kubb v6. */
export const isExtensionManifest = coreIsExtensionManifest

/** @deprecated The Kubb CLI and the registry check a manifest. Removed in Kubb v6. */
export const manifestProblems = coreManifestProblems

/** @deprecated Use `ast.ref.getName`. Removed in Kubb v6. */
export const extractRefName = ast.ref.getName

/** @deprecated Use `ast.ref.mergeSchema`. Removed in Kubb v6. */
export const syncSchemaRef = ast.ref.mergeSchema

/** @deprecated Use `ast.schema.is(node, 'string')`. Removed in Kubb v6. */
export const isStringType = (node: ast.SchemaNode): boolean => ast.schema.is(node, 'string')

/**
 * The name `macroDedupeUnion` had before 5.16. Kept so a plugin built against an older `@kubb/kit` keeps running.
 *
 * @deprecated Use `macroDedupeUnion`. Removed in Kubb v6.
 */
export const macroSimplifyUnion = macroDedupeUnion

/** @deprecated Use `definePrinter`. Removed in Kubb v6. */
export const createPrinter = definePrinter

/**
 * @deprecated Use `TemplateContext` instead.
 */
export type GeneratorContext<TOptions extends PluginType = PluginType> = TemplateContext<TOptions>

/**
 * Declares a named generator unit that walks the AST and emits files.
 *
 * `schema` runs for each schema node and `operation` for each operation node. `operations` runs
 * once after every operation node is walked. Return JSX, a `FileNode` or `Array<FileNode>`, or call `ctx.upsertFile()` manually and return `null` to
 * bypass rendering.
 *
 * `match`, `schema`, `operation` and `operations` run with the generator context as `this`, as `ctx`
 * and as `useKubb()`, so composables such as `useConfig()` work in them.
 *
 * @note Generators are consumed by plugins and registered with `addGenerator()` in `setup` or `kubb:plugin:setup`.
 *
 * @example
 * ```ts
 * import { defineGenerator } from '@kubb/kit'
 *
 * export const typeGenerator = defineGenerator({
 *   name: 'typescript',
 *   schema(node, ctx) {
 *     const { adapter, resolver, root, options } = ctx
 *     return <File ...><Type node={node} resolver={resolver} /></File>
 *   },
 * })
 * ```
 * @deprecated Use {@link Template} with `defineTemplate`, and return it in `templates` from `setup`. Removed in Kubb v6.
 */
export type Generator<TOptions extends PluginType = PluginType, TElement = unknown> = {
  /** Used in diagnostic messages and debug output. */
  name: string
  /**
   * @deprecated Leave it out, and return JSX or files. Removed in Kubb v6.
   */
  renderer?: RendererFactory<TElement> | null
  /** Checked before `schema` or `operation` runs for a node. Returning `false` skips that node. It does not gate `operations`. */
  match?: (node: SchemaNode | OperationNode, ctx: TemplateContext<TOptions>) => PossiblePromise<boolean>
  /** Called for each schema node in the AST walk, with the per-node options in `ctx.options`. */
  schema?: (node: SchemaNode, ctx: TemplateContext<TOptions>) => PossiblePromise<TElement | FileNode | Array<FileNode> | undefined | null>
  /** Called for each operation node in the AST walk, with the per-node options in `ctx.options`. */
  operation?: (node: OperationNode, ctx: TemplateContext<TOptions>) => PossiblePromise<TElement | FileNode | Array<FileNode> | undefined | null>
  /** Called once after all operations have been walked, with the plugin-level options in `ctx.options`. */
  operations?: (nodes: Array<OperationNode>, ctx: TemplateContext<TOptions>) => PossiblePromise<TElement | FileNode | Array<FileNode> | undefined | null>
  // ThisType instead of a `this` parameter, so a direct `generator.schema(node, ctx)` call still compiles.
} & ThisType<TemplateContext<TOptions>>

/**
 * Types a generator for a plugin.
 *
 * @deprecated Use `defineTemplate`. Removed in Kubb v6.
 */
export function defineGenerator<TOptions extends PluginType = PluginType, TElement = unknown>(
  generator: Generator<TOptions, TElement>,
): Generator<TOptions, TElement> {
  return generator
}

/**
 * Warns the user when the `resolver` option of a plugin is a list, since v6 takes one resolver or patch.
 */
export function reportResolverList({ plugin, options }: { plugin: string; options: object }): void {
  if (!('resolver' in options) || !Array.isArray(options.resolver)) return

  Diagnostics.report({
    code: Diagnostics.code.deprecated,
    severity: 'warning',
    plugin,
    message: `The \`resolver\` option of "${plugin}" is a list, which Kubb v6 removes.`,
    help: `Merge the list in your config, with the resolver of "${plugin}" first: \`resolver: Resolver.merge(ownResolver, ...list)\`. Import \`Resolver\` from \`kubb/kit\`.`,
  })
}

/**
 * Warns the user when a plugin defines `hooks`, since v6 refuses it.
 */
export function reportHooks({ plugin, hooks = {} }: { plugin: Pick<Plugin, 'name' | 'meta'>; hooks?: object }): void {
  const names = Object.keys(hooks)
  if (!names.length) return

  const { name, meta } = plugin
  Diagnostics.report({
    code: Diagnostics.code.deprecated,
    severity: 'warning',
    plugin: name,
    message: `Plugin "${name}" sets \`hooks\`, which Kubb v6 removes: \`${names.join('`, `')}\`.`,
    help: `Update "${name}". If its latest version still warns, report it ${meta?.issues ? `at ${meta.issues}` : 'to its maintainers'}. To fix the plugin itself, return \`templates\` and \`finalize\` from \`setup\`.`,
  })
}

// Returns the setup context of a plugin defined with kit's `defineExtension`, the only kind that runs kit's visitor.
function kitContext(name: string): KubbPluginSetupContext {
  const ctx = coreUseKubb<KubbContext>()
  if (!isSetupContext(ctx)) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.noContext,
      severity: 'error',
      plugin: ctx.plugin.name,
      message: `\`${name}()\` runs only in \`setup\` or \`kubb:plugin:setup\`.`,
      help: `Call \`${name}()\` inside \`setup\` or \`kubb:plugin:setup\`, including in code that setup awaits.`,
    })
  }
  if (ctx.memo.get(slot.kit(ctx.plugin.name))) return ctx

  throw new Diagnostics.Error({
    code: Diagnostics.code.noContext,
    severity: 'error',
    plugin: ctx.plugin.name,
    message: `\`${name}()\` was called for plugin "${ctx.plugin.name}", which is not defined with \`defineExtension\` from \`@kubb/kit\`.`,
    help: 'Import `defineExtension` from `@kubb/kit` instead of `@kubb/core`.',
  })
}

/**
 * Sets the resolved options of the plugin being set up.
 *
 * @deprecated Return `options` from `setup` instead. Removed in Kubb v6.
 */
export function setOptions<TFactory extends CorePluginType = CorePluginType>(options: TFactory['resolvedOptions']): void {
  coreSetOptions<TFactory>(options)
}

/**
 * Adds a raw file to the build output.
 *
 * @deprecated Return `files` from `setup` instead. Removed in Kubb v6.
 */
export function injectFile(file: UserFileNode): void {
  coreInjectFile(file)
}

// Turns what `render` returns into files with a deprecated `renderer`, so the visitor only sees JSX and files.
function withRenderer(render: RegisteredTemplate['render'], renderer: RendererFactory | null | undefined): RegisteredTemplate['render'] {
  if (!renderer) return render

  return async (node, ctx) => {
    const result = await render.call(ctx, node, ctx)
    if (!result || isFileResult(result)) return result
    using instance = renderer()
    await instance.render(result)
    // A copy, since a renderer can empty `files` on dispose.
    return [...instance.files]
  }
}

/**
 * Registers a template on the plugin being set up.
 *
 * @deprecated Return `templates` from `setup` instead. Removed in Kubb v6.
 */
export function addTemplate<TFactory extends PluginType = PluginType, TElement = unknown>(
  template: Template<TFactory, TElement>,
  {
    renderer,
  }: {
    /**
     * @deprecated Leave it out, and return JSX or files. Removed in Kubb v6.
     */
    renderer?: RendererFactory<TElement> | null
  } = {},
): void {
  registerTemplates({
    ctx: kitContext('addTemplate'),
    templates: [{ kind: template.kind, render: withRenderer(template.render as RegisteredTemplate['render'], renderer as RendererFactory | null | undefined) }],
  })
}

// One template per handler. `match` gates `schema` and `operation`, not `operations`, as it did for generators.
function fromGenerator(generator: Generator): Array<RegisteredTemplate> {
  const { name, renderer, match, schema, operation, operations } = generator
  const matched =
    (handler: (node: never, ctx: TemplateContext) => TemplateResult) =>
    async (node: SchemaNode | OperationNode, ctx: TemplateContext): Promise<unknown> =>
      !match || (await match.call(ctx, node, ctx)) ? handler.call(ctx, node as never, ctx) : null
  const templates: Array<RegisteredTemplate> = []
  if (schema) templates.push({ name, kind: 'Schema', render: withRenderer(matched(schema) as RegisteredTemplate['render'], renderer) })
  if (operation) templates.push({ name, kind: 'Operation', render: withRenderer(matched(operation) as RegisteredTemplate['render'], renderer) })
  if (operations)
    templates.push({ name, kind: 'Operations', render: withRenderer((node, ctx) => operations.call(ctx, (node as OperationsNode).operations, ctx), renderer) })
  return templates
}

/**
 * Registers generators on the plugin being set up.
 *
 * @deprecated Use `defineTemplate`, and return `templates` from `setup` instead. Removed in Kubb v6.
 *
 * @example
 * `addGenerator(typeGenerator, enumGenerator)`
 */
export function addGenerator<TFactory extends PluginType = PluginType, TElement = unknown>(...generators: Array<Generator<TFactory, TElement>>): void {
  registerTemplates({ ctx: kitContext('addGenerator'), templates: (generators as Array<Generator>).flatMap(fromGenerator) })
}

/**
 * Sets the resolver of the plugin being set up. It merges over the default resolver, so a partial patch replaces only the
 * methods it names.
 *
 * @deprecated Return `resolver` from `setup` instead. Removed in Kubb v6.
 */
export function setResolver<TResolver extends Resolver = Resolver>(resolver: ResolverInput<TResolver>): void {
  registerResolver({ ctx: kitContext('setResolver'), resolver: resolver as ResolverInput })
}

/**
 * Adds macros to the plugin being set up.
 *
 * @deprecated Return `macros` from `setup` instead. Removed in Kubb v6.
 */
export function addMacro(...macros: Array<Macro>): void {
  registerMacros({ ctx: kitContext('addMacro'), macros })
}

/**
 * Replaces the macros of the plugin being set up.
 *
 * @deprecated Return `macros` from `setup` instead, with the user's `macros` option in it. Removed in Kubb v6.
 */
export function setMacros(macros: ReadonlyArray<Macro>): void {
  const ctx = kitContext('setMacros')
  ctx.memo.set(slot.macros(ctx.plugin.name), [...macros])
}

/**
 * Provides a resolver under a shared name, so `from(name)` reads it without naming this plugin.
 *
 * @deprecated Return `provides` from `setup` instead. Removed in Kubb v6.
 */
export function provide<TName extends ProvideName>(name: TName, factory: () => Kubb.ProvideRegistry[TName], { priority }: { priority?: number } = {}): void {
  registerProvided({ ctx: kitContext('provide'), name, resolver: factory as () => Resolver, priority })
}

/**
 * Sets the printer factory of the plugin being set up.
 *
 * @deprecated Return `printer` from `setup` instead. Removed in Kubb v6.
 *
 * @example
 * `setPrinter((ctx) => printerTs({ optionalType: ctx.options.optionalType, resolver: ctx.resolver }))`
 */
export function setPrinter<TFactory extends PluginType = PluginType>(factory: PrinterFactory<TFactory>): void {
  registerPrinter({ ctx: kitContext('setPrinter'), printer: factory as PrinterFactory })
}

/**
 * The deprecated setup functions as methods of a plugin's setup context, so `kubb.addTemplate(...)` and `addTemplate(...)` do
 * the same.
 */
export type DeprecatedSetupMethods = {
  /** @deprecated Return `templates` from `setup` instead. Removed in Kubb v6. */
  addTemplate: typeof addTemplate
  /** @deprecated Use `defineTemplate`, and return `templates` from `setup` instead. Removed in Kubb v6. */
  addGenerator: typeof addGenerator
  /** @deprecated Return `resolver` from `setup` instead. Removed in Kubb v6. */
  setResolver: typeof setResolver
  /** @deprecated Return `macros` from `setup` instead. Removed in Kubb v6. */
  addMacro: typeof addMacro
  /** @deprecated Return `macros` from `setup` instead, with the user's `macros` option in it. Removed in Kubb v6. */
  setMacros: typeof setMacros
  /** @deprecated Return `printer` from `setup` instead. Removed in Kubb v6. */
  setPrinter: typeof setPrinter
  /** @deprecated Return `provides` from `setup` instead. Removed in Kubb v6. */
  provide: typeof provide
}

/**
 * Adds the deprecated setup functions to a plugin's setup context. A context that already has a method, such as a test mock
 * with spies, keeps its own.
 */
export function addSetupMethods<TContext extends KubbPluginSetupContext>(ctx: TContext): TContext & DeprecatedSetupMethods {
  const methods: DeprecatedSetupMethods = { addTemplate, addGenerator, setResolver, addMacro, setMacros, setPrinter, provide }

  return Object.assign(ctx, { ...methods, ...ctx })
}

/**
 * Returns the context of the running hook. Throws `KUBB_NO_CONTEXT` outside a plugin hook.
 *
 * @deprecated Use the `ctx` argument instead, and pass it to a helper that needs it. Removed in Kubb v6.
 */
export function useKubb<TContext extends KubbContext = KubbPluginSetupContext>(): TContext {
  return coreUseKubb<TContext>()
}

/**
 * Returns the same context as {@link useKubb}, or `undefined` outside a plugin hook.
 *
 * @deprecated Use the `ctx` argument instead, and pass it to a helper that needs it. Removed in Kubb v6.
 */
export function tryUseKubb<TContext extends KubbContext = KubbPluginSetupContext>(): TContext | undefined {
  return coreTryUseKubb<TContext>()
}

/**
 * Returns the resolved build configuration.
 *
 * @deprecated Use `ctx.config` instead. Removed in Kubb v6.
 */
export function useConfig(): Config {
  return coreUseConfig()
}

/**
 * Returns the options the user passed to the extension being set up.
 *
 * @deprecated Use the first argument of `setup` instead. Removed in Kubb v6.
 */
export function useOptions<TFactory extends CorePluginType = CorePluginType>(): TFactory['options'] {
  return coreUseOptions<TFactory>()
}

/**
 * Returns another plugin from the config, typed through `Kubb.PluginRegistry`.
 *
 * @deprecated Use `ctx.requirePlugin(name)` instead. Removed in Kubb v6.
 */
export function requirePlugin<TName extends PluginName>(name: TName): NormalizedPlugin<ResolvePluginOptions<TName>> {
  return coreRequirePlugin(name)
}

/**
 * Returns the resolver of a plugin or of a provided name. Reads the memo of the running hook unless you pass one.
 *
 * @deprecated Use `ctx.getResolver(name)` instead, or the argument of `resolver` in `provides` for the plugin's own resolver. Removed in Kubb v6.
 */
export function getResolver<TName extends PluginName | ProvideName>(pluginName: TName, memo: Memo = coreUseKubb().memo): ResolverFor<TName> {
  const ctx = coreTryUseKubb<KubbContext>()

  return readResolver({ name: pluginName, memo, requirePlugin: ctx && !isSetupContext(ctx) ? (name) => ctx.requirePlugin(name) : undefined })
}

type DeprecatedMemo = {
  /**
   * Returns a value computed once per build and shared by every plugin.
   *
   * @deprecated Use `ctx.memo(key, fn)` instead. Removed in Kubb v6.
   */
  <TKey extends MemoKey, TValue extends MemoValue<TKey>>(key: TKey, compute: () => TValue): TValue
  /**
   * @deprecated Use `ctx.memo.get(key)` instead. Removed in Kubb v6.
   */
  get: Memo['get']
  /**
   * @deprecated Use `ctx.memo.set(key, value)` instead. Removed in Kubb v6.
   */
  set: Memo['set']
  /**
   * @deprecated Use `ctx.memo.has(key)` instead. Removed in Kubb v6.
   */
  has: Memo['has']
}

/**
 * Returns the value `compute` made for `key`, cached in a store you own: a `Map`, a `WeakMap`, or one from `memo.create`. It
 * needs no build.
 *
 * @example
 * ```ts
 * const cache = memo.create<ast.SchemaNode, Array<string>>({ weak: true })
 * const refs = memo(cache, node, () => collectRefs(node))
 * ```
 */
export const memo: typeof storeMemo & DeprecatedMemo = coreMemo

// The template or printer context of the running hook, or a `KUBB_NO_CONTEXT` error that names the calling function.
function useFileContext(name: 'file' | 'from'): FileContext {
  const ctx = coreUseKubb<KubbContext>()
  if ('resolver' in ctx) return ctx as unknown as FileContext

  throw new Diagnostics.Error({
    code: Diagnostics.code.noContext,
    severity: 'error',
    plugin: ctx.plugin.name,
    message: `\`${name}()\` runs only in a generator or a printer factory.`,
    help: `Call \`${name}()\` inside a generator method or a printer factory.`,
  })
}

/**
 * The `<File>` props for the file the running template writes `node` to.
 *
 * @deprecated Use `ctx.file(node)` instead. Removed in Kubb v6.
 */
export function file(node: SchemaNode | OperationNode, options?: FileOptions): FileTarget {
  return resolveFile(useFileContext('file'), node, options)
}

/**
 * Another plugin's resolver, whose name members return the name plus the import from that plugin's file.
 *
 * @deprecated Use `ctx.from(source)` instead, also in the `printer` that `setup` returns. Removed in Kubb v6.
 */
export function from<TSource extends PluginName | ProvideName = never>(source?: TSource): From<SourceResolver<TSource>, SourceOptions<TSource>> {
  return resolveFrom(useFileContext('from'), source)
}

/**
 * Runs `fn` with `ctx` as its `this`, its argument and the context `useKubb()` reads.
 *
 * @deprecated Pass `ctx` to the code that needs it. A test calls `render(node, ctx)`. Removed in Kubb v6.
 */
export function withContext<TContext extends object, TResult>(ctx: TContext, fn: (this: TContext, ctx: TContext) => TResult): TResult {
  return coreWithContext(ctx, fn)
}

/**
 * Holds the context of the running hook.
 *
 * @deprecated Pass `ctx` to the code that needs it. A test calls `render(node, ctx)`. Removed in Kubb v6.
 */
export const kubbContext: typeof coreKubbContext = coreKubbContext

/**
 * The bare resolved options, returned from `setup` of a plugin. Without `options` and `templates` in it, TypeScript reports a
 * mistake in {@link PluginParts} instead of reading the object as options.
 *
 * @deprecated Return them as `options` instead. Removed in Kubb v6.
 */
export type ReturnedOptions<TResolvedOptions> = TResolvedOptions & {
  [K in Exclude<'options' | 'templates', keyof TResolvedOptions>]?: never
}

/**
 * An adapter defined with `build`.
 *
 * @deprecated Put `match` and `parse` on the definition instead. Removed in Kubb v6.
 */
export type DefineBuildForm = <T extends AdapterType = AdapterType>(
  definition: { kind: 'adapter' } & Parameters<typeof createAdapter<T>>[0],
) => AdapterFactory<T>
