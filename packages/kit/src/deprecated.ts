import { isSetupContext, type PossiblePromise } from '@internals/utils'
import { ast, type FileNode, type Macro, type OperationNode, type OperationsNode, type SchemaNode, type UserFileNode } from '@kubb/ast'
import {
  type AdapterFactory,
  type AdapterType,
  camelCase as camel,
  type createAdapter,
  type defineParser,
  Diagnostics,
  type ExtensionMeta,
  injectFile as coreInjectFile,
  type KubbContext,
  type KubbPluginSetupContext,
  type Memo,
  pascalCase as pascal,
  type ParserFactory,
  type PluginType as CorePluginType,
  type RendererFactory,
  setOptions as coreSetOptions,
  tryUseKubb,
  useKubb,
} from '@kubb/core'
import { definePrinter } from './authoring.ts'
import { type RegisteredTemplate, registerMacros, registerPrinter, registerProvided, registerResolver, registerTemplates, slot } from './composables.ts'
import { macroDedupeUnion } from './macros/macroDedupeUnion.ts'
import type { Resolver } from './resolver/resolver.ts'
import type { ResolverInput } from './resolver/types.ts'
import { type PartName, partNames } from './setup.ts'
import type { PluginType, PrinterFactory, ProvideName, Template, TemplateContext, TemplateResult } from './types.ts'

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
 * once after every operation node is walked. JSX elements render with `jsxRenderer` unless `renderer` says otherwise.
 * Return a `FileNode` or `Array<FileNode>` directly, or call `ctx.upsertFile()` manually and return `null` to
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
  /** Renderer factory for the elements the generator returns. Leave it unset to render JSX with `jsxRenderer`, or set `null` for a generator that only returns files. */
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

// Which part of the object `setup` returns replaces each function.
const replacements = {
  addTemplate: 'templates',
  addGenerator: 'templates',
  setResolver: 'resolver',
  addMacro: 'macros',
  setMacros: 'macros',
  setPrinter: 'printer',
  provide: 'provides',
  setOptions: 'options',
  injectFile: 'files',
} as const satisfies Record<string, PartName>

/**
 * A form that Kubb v6 removes: a setup function, `definePlugin`, or `setup` that returns the bare resolved options.
 */
export type DeprecatedForm = keyof typeof replacements | 'definePlugin' | 'returnedOptions'

/**
 * The part of a hook context that names the plugin and keeps its forms.
 */
export type PluginScope = { plugin: { name: string; meta?: ExtensionMeta }; memo: Memo }

/**
 * Records that a plugin uses a deprecated form, for the one warning {@link reportDeprecatedForms} gives.
 */
export function recordDeprecatedForm({ ctx: { plugin, memo }, form }: { ctx: PluginScope; form: DeprecatedForm }): void {
  const key = slot.deprecated(plugin.name)
  memo.set(key, new Set([...((memo.get(key) as Set<DeprecatedForm> | undefined) ?? []), form]))
}

/**
 * Reports one `KUBB_DEPRECATED` warning that lists every deprecated form the setup of a plugin used.
 */
export function reportDeprecatedForms({ plugin: { name, meta }, memo }: PluginScope): void {
  const forms = memo.get(slot.deprecated(name)) as Set<DeprecatedForm> | undefined
  if (!forms) return

  const used = [...forms]
  const parts = new Set(used.flatMap((form) => (form === 'definePlugin' ? [] : form === 'returnedOptions' ? ['options'] : [replacements[form]])))
  // Kubb reads the returned object as parts only when it has `options` or `templates`.
  if (parts.size > 0 && !parts.has('templates')) parts.add('options')
  const fixes = [
    forms.has('definePlugin') && 'define it with `defineExtension`',
    forms.has('addGenerator') && 'turn its generators into templates with `defineTemplate`',
    parts.size > 0 && `return \`{ ${partNames.filter((part) => parts.has(part)).join(', ')} }\` from \`setup\``,
  ].filter(Boolean)

  Diagnostics.report({
    code: Diagnostics.code.deprecated,
    severity: 'warning',
    plugin: name,
    message: `Plugin "${name}" uses APIs that Kubb v6 removes: ${used.map((form) => (form === 'returnedOptions' ? 'options returned from `setup`' : `\`${form}\``)).join(', ')}.`,
    help: `Update "${name}". If its latest version still warns, report it ${meta?.issues ? `at ${meta.issues}` : 'to its maintainers'}. To fix the plugin itself, ${fixes.join(', and ')}.`,
  })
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
    help: "Merge the list in your config, with the plugin's own resolver first: `resolver: Resolver.merge(resolverTs, ...list)`. Import `Resolver` from `kubb/kit`.",
  })
}

// Returns the setup context of a plugin defined with kit's `defineExtension`, the only kind that runs kit's visitor.
function kitContext(form: keyof typeof replacements): KubbPluginSetupContext {
  const ctx = useKubb<KubbContext>()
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

// `setOptions` and `injectFile` come from core, so they also run for an extension that is not kit's.
function recordCoreForm(form: 'setOptions' | 'injectFile'): void {
  const ctx = tryUseKubb()
  if (ctx && 'plugin' in ctx && ctx.memo.get(slot.kit(ctx.plugin.name))) recordDeprecatedForm({ ctx, form })
}

/**
 * Sets the resolved options of the plugin being set up.
 *
 * @deprecated Return `options` from `setup` instead. Removed in Kubb v6.
 */
export function setOptions<TFactory extends CorePluginType = CorePluginType>(options: TFactory['resolvedOptions']): void {
  recordCoreForm('setOptions')
  coreSetOptions<TFactory>(options)
}

/**
 * Adds a raw file to the build output.
 *
 * @deprecated Return `files` from `setup` instead. Removed in Kubb v6.
 */
export function injectFile(file: UserFileNode): void {
  recordCoreForm('injectFile')
  coreInjectFile(file)
}

/**
 * Registers a template on the plugin being set up. Pass `renderer` for elements other than JSX.
 *
 * @deprecated Return `templates` from `setup` instead. Removed in Kubb v6.
 */
export function addTemplate<TFactory extends PluginType = PluginType, TElement = unknown>(
  template: Template<TFactory, TElement>,
  { renderer }: { renderer?: RendererFactory<TElement> | null } = {},
): void {
  registerTemplates({
    ctx: kitContext('addTemplate'),
    templates: [{ kind: template.kind, render: template.render as RegisteredTemplate['render'], renderer: renderer as RegisteredTemplate['renderer'] }],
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
  if (schema) templates.push({ name, renderer, kind: 'Schema', render: matched(schema) as RegisteredTemplate['render'] })
  if (operation) templates.push({ name, renderer, kind: 'Operation', render: matched(operation) as RegisteredTemplate['render'] })
  if (operations) templates.push({ name, renderer, kind: 'Operations', render: (node, ctx) => operations.call(ctx, (node as OperationsNode).operations, ctx) })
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
