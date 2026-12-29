import { Diagnostics, type KubbPluginSetupContext, type Memo, type PluginName, type PluginVisitContext } from '@kubb/core'
import { pluginRecords } from '../record.ts'
import { slot } from '../slot.ts'
import type { ProvideName, ResolverFor } from '../types.ts'
import { Resolver } from './resolver.ts'
import type { ResolverInput } from './types.ts'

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

function defaultResolver({ name, memo }: { name: string; memo: Memo }): Resolver {
  return new Resolver({ pluginName: name, shared: memo.get('kubb:sharedSchemas') })
}

/**
 * Returns the resolver a plugin returned from `setup`, or for a provided name such as `'types'`, the resolver of its
 * provider. A plugin without one gets a default resolver, kept so the build has one resolver per plugin.
 *
 * A name that is neither provided nor a plugin in the config fails with `KUBB_PLUGIN_NOT_FOUND`, so a typo does not
 * silently get a default resolver.
 */
export function readResolver<TName extends PluginName | ProvideName>({
  name,
  ctx,
}: {
  name: TName
  ctx: Pick<PluginVisitContext, 'memo' | 'requirePlugin'>
}): ResolverFor<TName> {
  const provided = providedResolver(name, ctx.memo)
  if (provided) return provided as ResolverFor<TName>

  ctx.requirePlugin(name as PluginName)
  const records = pluginRecords(ctx.memo)
  const record = records.get(name)
  if (record) return record.resolver as ResolverFor<TName>

  // A plugin not defined with kit, or one read before its `setup` ran, gets a record with the default resolver.
  const resolver = defaultResolver({ name, memo: ctx.memo })
  records.set(name, { resolver, templates: [] })
  return resolver as ResolverFor<TName>
}

/**
 * Builds the resolver of the plugin being set up: its own merged over the default resolver, or the default resolver.
 *
 * Warns when {@link readResolver} already handed out a default resolver for this plugin, such as to a hook that ran
 * before its `setup`: that copy does not follow this resolver, and its name reservations stay apart from it.
 */
export function createResolver({ ctx, resolver }: { ctx: KubbPluginSetupContext; resolver: ResolverInput | undefined }): Resolver {
  const { name } = ctx.plugin
  // Set only when a reader asked for this plugin's resolver before this `setup`.
  const handedOut = pluginRecords(ctx.memo).get(name)?.resolver
  if (!resolver) return handedOut ?? defaultResolver({ name, memo: ctx.memo })

  if (handedOut) {
    Diagnostics.report({
      code: Diagnostics.code.pluginWarning,
      severity: 'warning',
      plugin: name,
      message: `The resolver of "${name}" was read with \`getResolver\` before "${name}" set its own, so that reader keeps the default resolver.`,
      help: `Read \`ctx.getResolver('${name}')\` in a template or a later hook, once "${name}" is set up.`,
    })
  }

  return Resolver.merge(defaultResolver({ name, memo: ctx.memo }), resolver)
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
  if (config.plugins.some((other) => other.meta.name === name)) {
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
