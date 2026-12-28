import { isSetupContext, type PossiblePromise, type memo as storeMemo } from '@internals/utils'
import { ast, type FileNode, type Macro, type OperationNode, type OperationsNode, type SchemaNode, type UserFileNode } from '@kubb/ast'
import {
  type AdapterFactory,
  type AdapterType,
  camelCase as camel,
  type Config,
  type createAdapter,
  type defineParser,
  Diagnostics,
  type ExtensionMeta,
  injectFile as coreInjectFile,
  type KubbContext,
  kubbContext as coreKubbContext,
  type KubbPluginSetupContext,
  type Memo,
  memo as coreMemo,
  type MemoKey,
  type MemoValue,
  type NormalizedPlugin,
  pascalCase as pascal,
  type ParserFactory,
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
  codeOwner,
  isFileResult,
  readResolver,
  type RegisteredTemplate,
  registerMacros,
  registerPrinter,
  registerProvided,
  registerResolver,
  registerTemplates,
  slot,
  visitContextOf,
} from './composables.ts'
import { type FileContext, type FileOptions, type FileTarget, resolveFile } from './file.ts'
import { type From, resolveFrom, type SourceOptions, type SourceResolver } from './from.ts'
import { macroDedupeUnion } from './macros/macroDedupeUnion.ts'
import type { Resolver } from './resolver/resolver.ts'
import type { ResolverInput } from './resolver/types.ts'
import { type PartName, partNames } from './setup.ts'
import type { PluginType, PrinterFactory, ProvideName, ResolverFor, Template, TemplateContext, TemplateResult } from './types.ts'

/** @deprecated Use `casing.camel`. Removed in Kubb v6. */
export const camelCase = camel

/** @deprecated Use `casing.pascal`. Removed in Kubb v6. */
export const pascalCase = pascal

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

// Which part of the object `setup` returns replaces each deprecated form.
const partForms = {
  addTemplate: 'templates',
  addGenerator: 'templates',
  renderer: 'templates',
  setResolver: 'resolver',
  addMacro: 'macros',
  setMacros: 'macros',
  setPrinter: 'printer',
  provide: 'provides',
  setOptions: 'options',
  injectFile: 'files',
  returnedOptions: 'options',
} as const satisfies Record<string, PartName>

type PartForm = keyof typeof partForms

/**
 * A form that Kubb v6 removes: a setup function, `definePlugin`, `setup` that returns the bare resolved options, or a function
 * that finds the running plugin by itself.
 */
export type DeprecatedForm =
  | PartForm
  | 'definePlugin'
  | 'useKubb'
  | 'tryUseKubb'
  | 'useConfig'
  | 'useOptions'
  | 'getResolver'
  | 'requirePlugin'
  | 'memo(key, fn)'
  | 'memo.get'
  | 'memo.set'
  | 'memo.has'
  | 'file'
  | 'from'
  | 'withContext'
  | 'kubbContext'
  | 'resolver.imports'

function isPartForm(form: DeprecatedForm): form is PartForm {
  return Object.hasOwn(partForms, form)
}

/**
 * The part of a hook context that names the plugin and keeps its forms.
 */
export type PluginScope = { plugin: { name: string; meta?: ExtensionMeta }; memo: Memo }

/**
 * Records that a plugin uses a deprecated form, for the one warning {@link trackDeprecatedForms} gives.
 */
export function recordDeprecatedForm({ ctx: { plugin, memo }, form }: { ctx: PluginScope; form: DeprecatedForm }): void {
  const key = slot.deprecated(plugin.name)
  const forms = (memo.get(key) as Set<DeprecatedForm> | undefined) ?? new Set()
  memo.set(key, forms.add(form))
}

// What the author of the plugin changes. The last fix ends with a hint for the user.
function getFixes({ name, forms }: { name: string; forms: ReadonlySet<DeprecatedForm> }): Array<string> {
  const used = [...forms]
  const parts = new Set(used.filter(isPartForm).map((form) => partForms[form]))
  // Kubb reads the returned object as parts only when it has `options` or `templates`.
  if (parts.size > 0 && !parts.has('templates')) parts.add('options')

  return [
    forms.has('definePlugin') && 'define it with `defineExtension`',
    forms.has('addGenerator') && 'turn its generators into templates with `defineTemplate`',
    forms.has('renderer') && 'drop `renderer` and return JSX or files',
    parts.size > 0 && `return \`{ ${partNames.filter((part) => parts.has(part)).join(', ')} }\` from \`setup\``,
    forms.has('resolver.imports') && 'import each schema in the printer handler that prints its name, with `this.import`',
    used.some((form) => form !== 'definePlugin' && form !== 'resolver.imports' && !isPartForm(form)) &&
      `read the build from the \`ctx\` argument. If your config gives "${name}" a resolver or macros that call these functions, change those`,
  ].filter((fix) => typeof fix === 'string')
}

// Reports one `KUBB_DEPRECATED` warning that lists every deprecated form the plugin used.
function reportDeprecatedForms({ plugin: { name, meta }, memo }: PluginScope): void {
  const forms = memo.get(slot.deprecated(name)) as Set<DeprecatedForm> | undefined
  if (!forms) return

  const names = [...forms].map((form) => (form === 'returnedOptions' ? 'options returned from `setup`' : `\`${form}\``))

  Diagnostics.report({
    code: Diagnostics.code.deprecated,
    severity: 'warning',
    plugin: name,
    message: `Plugin "${name}" uses APIs that Kubb v6 removes: ${names.join(', ')}.`,
    help: `Update "${name}". If its latest version still warns, report it ${meta?.issues ? `at ${meta.issues}` : 'to its maintainers'}. To fix the plugin itself, ${getFixes({ name, forms }).join(', and ')}.`,
  })
}

/**
 * A plugin hook, whatever its event passes.
 */
export type AnyHook = (...args: Array<never>) => unknown

/**
 * Wraps the hooks a plugin defines, so a deprecated form in one counts for this plugin, also when another plugin's hook fires
 * the event. The last event of the build gives the warning, so it covers every hook.
 */
export function trackDeprecatedForms({ meta, hooks }: { meta: ExtensionMeta; hooks: Record<string, unknown> }): Record<string, AnyHook | undefined> {
  const { name } = meta
  const tracked: Record<string, AnyHook | undefined> = {}
  for (const [event, hook] of Object.entries(hooks as Record<string, AnyHook | undefined>)) {
    tracked[event] =
      hook &&
      function (this: unknown, ...args) {
        return codeOwner.run(name, () => hook.apply(this, args))
      }
  }

  const ownEnd = tracked['kubb:build:end']
  tracked['kubb:build:end'] = async function (this: unknown, ...args) {
    try {
      await ownEnd?.apply(this, args)
    } finally {
      // A build that another plugin's hook starts still runs with the context of that hook.
      const memo = visitContextOf(args)?.memo ?? coreTryUseKubb()?.memo
      if (memo) reportDeprecatedForms({ plugin: { name, meta }, memo })
    }
  }

  return tracked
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

// Returns the setup context of a plugin defined with kit's `defineExtension`, the only kind that runs kit's visitor.
function kitContext(form: PartForm): KubbPluginSetupContext {
  const ctx = coreUseKubb<KubbContext>()
  if (!isSetupContext(ctx)) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.noContext,
      severity: 'error',
      plugin: ctx.plugin.name,
      message: `\`${form}()\` runs only in \`setup\` or \`kubb:plugin:setup\`.`,
      help: `Call \`${form}()\` inside \`setup\` or \`kubb:plugin:setup\`, including in code that setup awaits.`,
    })
  }
  if (ctx.memo.get(slot.kit(ctx.plugin.name))) {
    recordDeprecatedForm({ ctx, form })

    return ctx
  }

  throw new Diagnostics.Error({
    code: Diagnostics.code.noContext,
    severity: 'error',
    plugin: ctx.plugin.name,
    message: `\`${form}()\` was called for plugin "${ctx.plugin.name}", which is not defined with \`defineExtension\` from \`@kubb/kit\`.`,
    help: 'Import `defineExtension` from `@kubb/kit` instead of `@kubb/core`.',
  })
}

/**
 * Records a deprecated form for the plugin whose code runs. A test, and an extension that is not a plugin from kit, have no warning to add to.
 */
export function recordForm(form: DeprecatedForm): void {
  const ctx = coreTryUseKubb()
  if (!ctx || !('plugin' in ctx)) return

  const { plugin, memo } = ctx as Partial<PluginScope>
  // The `memo` of a test context can be a plain function.
  if (!memo?.get) return

  // The owner is not in this build when one of its hooks started the build.
  const name = [codeOwner.getStore(), plugin?.name].find((candidate) => candidate && memo.get(slot.kit(candidate)))
  if (name) recordDeprecatedForm({ ctx: { plugin: { name }, memo }, form })
}

/**
 * Sets the resolved options of the plugin being set up.
 *
 * @deprecated Return `options` from `setup` instead. Removed in Kubb v6.
 */
export function setOptions<TFactory extends CorePluginType = CorePluginType>(options: TFactory['resolvedOptions']): void {
  recordForm('setOptions')
  coreSetOptions<TFactory>(options)
}

/**
 * Adds a raw file to the build output.
 *
 * @deprecated Return `files` from `setup` instead. Removed in Kubb v6.
 */
export function injectFile(file: UserFileNode): void {
  recordForm('injectFile')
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
  const ctx = kitContext('addTemplate')
  if (renderer !== undefined) recordDeprecatedForm({ ctx, form: 'renderer' })
  registerTemplates({
    ctx,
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
  const ctx = kitContext('addGenerator')
  if (generators.some(({ renderer }) => renderer !== undefined)) recordDeprecatedForm({ ctx, form: 'renderer' })
  registerTemplates({ ctx, templates: (generators as Array<Generator>).flatMap(fromGenerator) })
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
  recordForm('useKubb')

  return coreUseKubb<TContext>()
}

/**
 * Returns the same context as {@link useKubb}, or `undefined` outside a plugin hook.
 *
 * @deprecated Use the `ctx` argument instead, and pass it to a helper that needs it. Removed in Kubb v6.
 */
export function tryUseKubb<TContext extends KubbContext = KubbPluginSetupContext>(): TContext | undefined {
  recordForm('tryUseKubb')

  return coreTryUseKubb<TContext>()
}

/**
 * Returns the resolved build configuration.
 *
 * @deprecated Use `ctx.config` instead. Removed in Kubb v6.
 */
export function useConfig(): Config {
  recordForm('useConfig')

  return coreUseConfig()
}

/**
 * Returns the options the user passed to the extension being set up.
 *
 * @deprecated Use the first argument of `setup` instead. Removed in Kubb v6.
 */
export function useOptions<TFactory extends CorePluginType = CorePluginType>(): TFactory['options'] {
  recordForm('useOptions')

  return coreUseOptions<TFactory>()
}

/**
 * Returns another plugin from the config, typed through `Kubb.PluginRegistry`.
 *
 * @deprecated Use `ctx.requirePlugin(name)` instead. Removed in Kubb v6.
 */
export function requirePlugin<TName extends PluginName>(name: TName): NormalizedPlugin<ResolvePluginOptions<TName>> {
  recordForm('requirePlugin')

  return coreRequirePlugin(name)
}

/**
 * Returns the resolver of a plugin or of a provided name. Reads the memo of the running hook unless you pass one.
 *
 * @deprecated Use `ctx.getResolver(name)` instead, or the argument of `resolver` in `provides` for the plugin's own resolver. Removed in Kubb v6.
 */
export function getResolver<TName extends PluginName | ProvideName>(pluginName: TName, memo: Memo = coreUseKubb().memo): ResolverFor<TName> {
  recordForm('getResolver')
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
export const memo: typeof storeMemo & DeprecatedMemo = Object.assign(
  (...args: [string, () => unknown] | Parameters<typeof storeMemo>) => {
    if (args.length < 3) recordForm('memo(key, fn)')
    return (coreMemo as (...args: Array<unknown>) => unknown)(...args)
  },
  {
    create: coreMemo.create,
    get(key: MemoKey) {
      recordForm('memo.get')

      return coreMemo.get(key)
    },
    set<TKey extends MemoKey>(key: TKey, value: MemoValue<TKey>) {
      recordForm('memo.set')

      return coreMemo.set(key, value)
    },
    has(key: MemoKey) {
      recordForm('memo.has')

      return coreMemo.has(key)
    },
  },
) as typeof storeMemo & DeprecatedMemo

// The template or printer context of the running hook, or a `KUBB_NO_CONTEXT` error that names the calling function.
function useFileContext(name: 'file' | 'from'): FileContext {
  recordForm(name)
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
  recordForm('withContext')

  return coreWithContext(ctx, fn)
}

/**
 * Holds the context of the running hook.
 *
 * @deprecated Pass `ctx` to the code that needs it. A test calls `render(node, ctx)`. Removed in Kubb v6.
 */
export const kubbContext: typeof coreKubbContext = new Proxy(coreKubbContext, {
  get(store, key) {
    recordForm('kubbContext')
    const member: unknown = Reflect.get(store, key)

    return typeof member === 'function' ? member.bind(store) : member
  },
})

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
 * An adapter or a parser defined with `build`.
 *
 * @deprecated Put `match` and `parse` on the definition instead. Removed in Kubb v6.
 */
export type DefineBuildForm = (<TOptions extends object = object, TMeta extends object = object, TNode = unknown>(
  definition: { kind: 'parser' } & Parameters<typeof defineParser<TOptions, TMeta, TNode>>[0],
) => ParserFactory<TOptions, TMeta, TNode>) &
  (<T extends AdapterType = AdapterType>(definition: { kind: 'adapter' } & Parameters<typeof createAdapter<T>>[0]) => AdapterFactory<T>)
