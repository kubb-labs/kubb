import type { Macro, OperationNode, OperationsNode, SchemaNode } from '@kubb/ast'
import { isSetupContext } from '@internals/utils'
import { Diagnostics, type KubbContext, type KubbPluginSetupContext, type Memo, type PluginName, type RendererFactory, tryUseKubb, useKubb } from '@kubb/core'
import type { LocationOptions } from './file.ts'
import { Resolver } from './resolver/resolver.ts'
import type { ResolverInput } from './resolver/types.ts'
import type {
  Generator,
  TemplateContext,
  PluginType,
  PrinterFactory,
  ProvideName,
  ResolverFor,
  Template,
  TemplateKind,
  TemplateNode,
  TemplateResult,
} from './types.ts'

/**
 * Every memo slot kit keeps. Per plugin under `<plugin>:<slot>`, `provided` for a shared name under `kit:provide:<name>`,
 * and the build-wide `fromSchemas` and `schemaPaths` (per file extension).
 */
export const slot = {
  kit: (name: string) => `${name}:kit`,
  templates: (name: string) => `${name}:templates`,
  resolver: (name: string) => `${name}:resolver`,
  macros: (name: string) => `${name}:macros`,
  printer: (name: string) => `${name}:printer`,
  visit: (name: string) => `${name}:visit`,
  provided: (name: string) => `kit:provide:${name}`,
  fromSchemas: 'kit:from:schemas',
  schemaPaths: (extname: string) => `file:schemaPaths:${extname}`,
} as const

/**
 * What one plugin's walk shares, under `slot.visit`, with `from()` in the templates of every plugin. `from()` adds a node
 * the plugin's `include` rules leave out to `demanded`, and the plugin renders it after the walk.
 */
export type PeerState = {
  // Template kinds the plugin renders. A node of another kind gets no file, demanded or not.
  kinds: ReadonlySet<TemplateKind>
  // The schemas the walk renders, by input node, with the options it renders each with. An `Error` marks a schema whose macros threw.
  schemas: ReadonlyMap<SchemaNode, { options: LocationOptions } | Error>
  // Schema names the walk leaves out because only schemas the `exclude` rules drop use them.
  excludedNames: ReadonlySet<string>
  // Nodes to render after the walk, keyed by pointer, so two plugins asking for one operation render it once.
  demanded: Map<string | SchemaNode | OperationNode, SchemaNode | OperationNode>
  // Keys of `demanded` already rendered.
  served: Set<string | SchemaNode | OperationNode>
}

type Provided = { priority: number; factory: () => Resolver; resolver?: Resolver }

/**
 * The resolver of the provider of `name`, built once per build so every reader shares its name reservations. `undefined` when nothing provides `name`.
 */
export function providedResolver(name: string, memo: Memo): Resolver | undefined {
  const provided = memo.get(slot.provided(name)) as Provided | undefined
  if (!provided) return undefined
  provided.resolver ??= provided.factory()
  return provided.resolver
}

// Default resolvers `getResolver` handed out before the plugin set its own, so `setResolver` can tell it replaces one in use.
const defaultResolvers = new WeakSet<Resolver>()

/**
 * Returns the resolver a plugin keeps in memo, or for a provided name such as `'types'`, the resolver of its provider. Without one, it stores and returns a default resolver for
 * that plugin, so the build keeps one resolver per plugin. Reads the memo of the running hook unless you pass one.
 *
 * In a hook after setup, such as a template or a visit hook, a name that is neither provided nor a plugin in the config throws
 * `KUBB_PLUGIN_NOT_FOUND`, so a typo does not silently get a default resolver. In `setup` the name is not checked, since the
 * plugin or provider it names may not be set up yet.
 *
 * @example
 * `getResolver('plugin-ts').file({ name: 'pet', extname: '.ts', root, output })`
 */
export function getResolver<TName extends PluginName | ProvideName>(pluginName: TName, memo: Memo = useKubb().memo): ResolverFor<TName> {
  const provided = providedResolver(pluginName, memo)
  if (provided) return provided as ResolverFor<TName>

  const key = slot.resolver(pluginName)
  const stored = memo.get(key) as Resolver | undefined
  // A setup can run before the plugin or provider it reads, so only the hooks after setup check the name, also for a default a setup cached.
  const ctx = tryUseKubb<KubbContext>()
  if (ctx && !isSetupContext(ctx) && (!stored || defaultResolvers.has(stored))) ctx.requirePlugin(pluginName as PluginName)
  if (stored) return stored as ResolverFor<TName>

  const resolver = new Resolver({ pluginName, shared: memo.get('kubb:sharedSchemas') })
  defaultResolvers.add(resolver)
  memo.set(key, resolver)
  return resolver as ResolverFor<TName>
}

// Returns the setup context of a plugin defined with kit's `defineExtension`, the only kind that runs kit's visitor.
function kitContext(caller: string): KubbPluginSetupContext {
  const ctx = useKubb<KubbContext>()
  if (!isSetupContext(ctx)) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.noContext,
      severity: 'error',
      plugin: ctx.plugin.name,
      message: `\`${caller}()\` runs only in \`setup\` or \`kubb:plugin:setup\`.`,
      help: `Call \`${caller}()\` inside \`setup\` or \`kubb:plugin:setup\`, including in code that setup awaits.`,
    })
  }
  if (ctx.memo.get(slot.kit(ctx.plugin.name))) return ctx

  throw new Diagnostics.Error({
    code: Diagnostics.code.noContext,
    severity: 'error',
    plugin: ctx.plugin.name,
    message: `\`${caller}()\` was called for plugin "${ctx.plugin.name}", which is not defined with \`defineExtension\` from \`@kubb/kit\`.`,
    help: 'Import `defineExtension` from `@kubb/kit` instead of `@kubb/core`.',
  })
}

/** A template as kit stores it, with the name diagnostics show. */
export type RegisteredTemplate = {
  name: string
  kind: TemplateKind
  render: (node: TemplateNode[TemplateKind], ctx: TemplateContext) => TemplateResult
  renderer?: RendererFactory | null
}

function addTemplates(name: string, memo: Memo, templates: Array<RegisteredTemplate>): void {
  const key = slot.templates(name)
  memo.set(key, [...((memo.get(key) as Array<RegisteredTemplate> | undefined) ?? []), ...templates])
}

/** Registers a template on the plugin being set up. Pass `renderer` for elements other than JSX. */
export function addTemplate<TFactory extends PluginType = PluginType, TElement = unknown>(
  template: Template<TFactory, TElement>,
  options: { renderer?: RendererFactory<TElement> | null } = {},
): void {
  const ctx = kitContext('addTemplate')
  addTemplates(ctx.plugin.name, ctx.memo, [
    {
      name: `${ctx.plugin.name} ${template.kind} template`,
      kind: template.kind,
      render: template.render as RegisteredTemplate['render'],
      renderer: options.renderer as RendererFactory | null | undefined,
    },
  ])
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
 * @deprecated Use `defineTemplate` and `addTemplate`. Removed in Kubb v6.
 *
 * @example
 * `addGenerator(typeGenerator, enumGenerator)`
 */
export function addGenerator<TFactory extends PluginType = PluginType, TElement = unknown>(...generators: Array<Generator<TFactory, TElement>>): void {
  const ctx = kitContext('addGenerator')
  addTemplates(ctx.plugin.name, ctx.memo, (generators as Array<Generator>).flatMap(fromGenerator))
}

/**
 * Sets the resolver of the plugin being set up. Overrides merge over the default resolver, so a
 * partial patch replaces only the methods it names.
 *
 * Warns when `getResolver` already handed out a default resolver for this plugin, such as to a plugin set up
 * earlier: that copy does not follow this resolver, and its name reservations stay apart from it.
 */
export function setResolver<TResolver extends Resolver = Resolver>(resolver: ResolverInput<TResolver>): void {
  const ctx = kitContext('setResolver')
  const { name } = ctx.plugin
  const current = ctx.memo.get(slot.resolver(name)) as Resolver | undefined
  if (current && defaultResolvers.has(current)) {
    Diagnostics.report({
      code: Diagnostics.code.pluginWarning,
      severity: 'warning',
      plugin: name,
      message: `The resolver of "${name}" was read with \`getResolver\` before \`setResolver\` ran, so that reader keeps the default resolver.`,
      help: `Read \`getResolver('${name}')\` in a generator or a later hook, not in a setup that runs before "${name}" is set up.`,
    })
  }
  const shared = ctx.memo.get('kubb:sharedSchemas')
  const parts = (Array.isArray(resolver) ? resolver : [resolver]) as Array<Resolver>
  ctx.memo.set(slot.resolver(name), Resolver.merge(new Resolver({ pluginName: name, shared }), ...parts))
}

/**
 * Adds macros to the plugin being set up. Macros with the same `enforce` run in the order they
 * are added. `enforce: 'pre'` macros run first and `enforce: 'post'` macros run last.
 */
export function addMacro(...macros: Array<Macro>): void {
  const ctx = kitContext('addMacro')
  const key = slot.macros(ctx.plugin.name)
  ctx.memo.set(key, [...((ctx.memo.get(key) as Array<Macro> | undefined) ?? []), ...macros])
}

/**
 * Replaces the macros of the plugin being set up.
 *
 * @deprecated Use `addMacro(...macros)`, and pass the user's `macros` option to it yourself. `addMacro` adds to the macros registered so far, where `setMacros` replaces them. Removed in Kubb v6.
 */
export function setMacros(macros: ReadonlyArray<Macro>): void {
  const ctx = kitContext('setMacros')
  ctx.memo.set(slot.macros(ctx.plugin.name), [...macros])
}

/**
 * Provides a resolver under a shared name, so `from(name)` reads it without naming this plugin.
 * The provider with the highest `priority` wins. On a tie, the first one stays. Kit calls `factory` once, when a generator first asks.
 */
export function provide<TName extends ProvideName>(
  name: TName,
  factory: () => Kubb.ProvideRegistry[TName],
  { priority = 0 }: { priority?: number } = {},
): void {
  const ctx = kitContext('provide')
  if (ctx.config.plugins.some((plugin) => plugin.name === name)) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.pluginFailed,
      severity: 'error',
      plugin: ctx.plugin.name,
      message: `\`provide('${name}')\` uses the name of a plugin in the config, so it would replace that plugin's resolver.`,
      help: 'Provide a shared name that no plugin uses, such as `types`.',
    })
  }
  const key = slot.provided(name)
  const current = ctx.memo.get(key) as Provided | undefined
  if (!current || priority > current.priority) ctx.memo.set(key, { priority, factory: factory as () => Resolver })
}

/**
 * Sets the printer factory of the plugin being set up. Kit calls it with the printer context, once
 * per build and once per matching `override`, and hands the result to generators as `ctx.printer`.
 *
 * @example
 * `setPrinter((ctx) => printerTs({ optionalType: ctx.options.optionalType, resolver: ctx.resolver }))`
 */
export function setPrinter<TFactory extends PluginType = PluginType>(factory: PrinterFactory<TFactory>): void {
  const ctx = kitContext('setPrinter')
  ctx.memo.set(slot.printer(ctx.plugin.name), factory)
}
