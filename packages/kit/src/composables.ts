import type { Macro } from '@kubb/ast'
import { isSetupContext } from '@internals/utils'
import { Diagnostics, type KubbContext, type KubbPluginSetupContext, type Memo, type PluginName, type RendererFactory, tryUseKubb, useKubb } from '@kubb/core'
import { Resolver } from './resolver/resolver.ts'
import type { ResolverInput } from './resolver/types.ts'
import type { TemplateContext, PrinterFactory, ProvideName, ResolverFor, TemplateKind, TemplateNode, TemplateResult } from './types.ts'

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
  walkedSchemas: (name: string) => `${name}:walkedSchemas`,
  deprecated: (name: string) => `${name}:deprecated`,
  provided: (name: string) => `kit:provide:${name}`,
  fromSchemas: 'kit:from:schemas',
  schemaPaths: (extname: string) => `file:schemaPaths:${extname}`,
} as const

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

// Default resolvers `getResolver` handed out before the plugin set its own, so `registerResolver` can tell it replaces one in use.
const defaultResolvers = new WeakSet<Resolver>()

/**
 * Returns the resolver a plugin keeps in memo, or for a provided name such as `'types'`, the resolver of its provider. Without one, it stores and returns a default resolver for
 * that plugin, so the build keeps one resolver per plugin.
 *
 * `requirePlugin` fails for a name that is neither provided nor a plugin in the config, so a typo does not silently get a
 * default resolver. A setup leaves it out, since the plugin or provider it names may not be set up yet.
 */
export function readResolver<TName extends PluginName | ProvideName>({
  name,
  memo,
  requirePlugin,
}: {
  name: TName
  memo: Memo
  requirePlugin?: (name: PluginName) => unknown
}): ResolverFor<TName> {
  const provided = providedResolver(name, memo)
  if (provided) return provided as ResolverFor<TName>

  const key = slot.resolver(name)
  const stored = memo.get(key) as Resolver | undefined
  // Also for a default a setup cached.
  if (!stored || defaultResolvers.has(stored)) requirePlugin?.(name as PluginName)
  if (stored) return stored as ResolverFor<TName>

  const resolver = new Resolver({ pluginName: name, shared: memo.get('kubb:sharedSchemas') })
  defaultResolvers.add(resolver)
  memo.set(key, resolver)
  return resolver as ResolverFor<TName>
}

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
  // A setup can run before the plugin or provider it reads, so only the hooks after setup check the name.
  const ctx = tryUseKubb<KubbContext>()

  return readResolver({ name: pluginName, memo, requirePlugin: ctx && !isSetupContext(ctx) ? (name) => ctx.requirePlugin(name) : undefined })
}

/** A template as kit stores it, with the name diagnostics show. */
export type RegisteredTemplate = {
  name: string
  kind: TemplateKind
  render: (node: TemplateNode[TemplateKind], ctx: TemplateContext) => TemplateResult
  renderer?: RendererFactory | null
}

function append<T>({ memo, key, items }: { memo: Memo; key: string; items: ReadonlyArray<T> }): void {
  memo.set(key, [...((memo.get(key) as Array<T> | undefined) ?? []), ...items])
}

/**
 * Adds templates to the plugin being set up. A template without a `name` is named after the plugin and its kind.
 */
export function registerTemplates({
  ctx: { plugin, memo },
  templates,
}: {
  ctx: KubbPluginSetupContext
  templates: ReadonlyArray<Omit<RegisteredTemplate, 'name'> & { name?: string }>
}): void {
  const items = templates.map((template) => ({ name: `${plugin.name} ${template.kind} template`, ...template }))
  append<RegisteredTemplate>({ memo, key: slot.templates(plugin.name), items })
}

/**
 * Sets the resolver of the plugin being set up, merged over the default resolver.
 *
 * Warns when `getResolver` already handed out a default resolver for this plugin, such as to a plugin set up
 * earlier: that copy does not follow this resolver, and its name reservations stay apart from it.
 */
export function registerResolver({ ctx: { plugin, memo }, resolver }: { ctx: KubbPluginSetupContext; resolver: ResolverInput }): void {
  const { name } = plugin
  const current = memo.get(slot.resolver(name)) as Resolver | undefined
  if (current && defaultResolvers.has(current)) {
    Diagnostics.report({
      code: Diagnostics.code.pluginWarning,
      severity: 'warning',
      plugin: name,
      message: `The resolver of "${name}" was read with \`getResolver\` before "${name}" set its own, so that reader keeps the default resolver.`,
      help: `Read \`getResolver('${name}')\` in a template or a later hook, not in a setup that runs before "${name}" is set up.`,
    })
  }
  memo.set(slot.resolver(name), Resolver.merge(new Resolver({ pluginName: name, shared: memo.get('kubb:sharedSchemas') }), resolver))
}

/**
 * Adds macros to the plugin being set up.
 */
export function registerMacros({ ctx: { plugin, memo }, macros }: { ctx: KubbPluginSetupContext; macros: ReadonlyArray<Macro> }): void {
  append({ memo, key: slot.macros(plugin.name), items: macros })
}

/**
 * Provides a resolver under a shared name. The highest `priority` wins, and on a tie the first one stays.
 */
export function registerProvided({
  ctx: { config, plugin, memo },
  name,
  resolver,
  priority = 0,
}: {
  ctx: KubbPluginSetupContext
  name: string
  resolver: () => Resolver
  priority?: number
}): void {
  if (config.plugins.some((other) => other.name === name)) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.pluginFailed,
      severity: 'error',
      plugin: plugin.name,
      message: `"${plugin.name}" provides a resolver under the name "${name}", which is a plugin in the config, so it would replace that plugin's resolver.`,
      help: 'Provide a shared name that no plugin uses, such as `types`.',
    })
  }
  const key = slot.provided(name)
  const current = memo.get(key) as Provided | undefined
  if (!current || priority > current.priority) memo.set(key, { priority, factory: resolver })
}

/**
 * Sets the printer factory of the plugin being set up.
 */
export function registerPrinter({ ctx: { plugin, memo }, printer }: { ctx: KubbPluginSetupContext; printer: PrinterFactory }): void {
  memo.set(slot.printer(plugin.name), printer)
}
