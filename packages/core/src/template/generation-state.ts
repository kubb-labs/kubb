import type { SchemaNode } from '@kubb/ast'
import { Diagnostics } from '../diagnostics/diagnostics.ts'
import type { NormalizedPlugin, PluginName, ProvideName, ResolverFor } from '../extension/plugin.ts'
import type { Group, Output } from '../extension/plugin-output.ts'
import { pluginNotFoundError } from '../extension/resolve-plugins.ts'
import { Resolver } from '../resolver/resolver.ts'
import type { ResolverInput } from '../resolver/resolver-options.ts'
import type { Config } from '../config/config.ts'

type Provided = { priority: number; factory: () => Resolver; resolver?: Resolver | undefined }

/**
 * What the plugins of one generation share, which the template runtime reads. It is the part of a `Generation` that
 * `ctx.from`, `ctx.file` and the resolvers work on. Each plugin's own state, such as its resolver and its templates,
 * sits on its `NormalizedPlugin`.
 */
export type GenerationState = {
  config: Config
  plugins: ReadonlyMap<string, NormalizedPlugin>
  /** The absolute `shared.path` and the shared schemas this generation defines. */
  shared: { path: string; schemas: Array<string>; written: Map<string, string> } | undefined
  /** The resolvers plugins offer in `provides`, by shared name. */
  provided: Map<string, Provided>
  /** Paths `ctx.from` named, so their imports are written relative to the importing file. */
  generatedPaths: Set<string>
  /** The document's schemas by name, built on first read. */
  schemasByName?: ReadonlyMap<string, SchemaNode> | undefined
  /** Lowercase schema file paths per file extension, resolver, output and group. */
  schemaPaths: Map<string, WeakMap<Resolver, WeakMap<Output, Map<Group | undefined, Set<string>>>>>
}

/**
 * The resolver of the provider of `name`, built once per generation so every reader shares its name reservations. `undefined` when nothing provides `name`.
 */
export function providedResolver({ generation, name }: { generation: GenerationState; name: string }): Resolver | undefined {
  const provided = generation.provided.get(name)
  if (!provided) return undefined
  provided.resolver ??= provided.factory()
  return provided.resolver
}

function defaultResolver({ generation, name }: { generation: GenerationState; name: string }): Resolver {
  return new Resolver({ pluginName: name, shared: generation.shared })
}

/**
 * The plugin's own resolver. A plugin read before its `setup` ran gets the default resolver.
 */
export function readOwnResolver({ generation, plugin }: { generation: GenerationState; plugin: NormalizedPlugin }): Resolver {
  plugin.resolver ??= defaultResolver({ generation, name: plugin.name })
  return plugin.resolver
}

/**
 * Returns the resolver a plugin returned from `setup`, or for a provided name such as `'types'`, the resolver of its
 * provider. A plugin without one gets a default resolver, kept so the generation has one resolver per plugin.
 *
 * A name that is neither provided nor a plugin in the config fails with `KUBB_PLUGIN_NOT_FOUND`, so a typo does not
 * silently get a default resolver.
 */
export function readResolver<TName extends PluginName | ProvideName>({
  build: generation,
  name,
  requirePlugin,
}: {
  build: GenerationState
  name: TName
  requirePlugin: (name: PluginName) => unknown
}): ResolverFor<TName> {
  const provided = providedResolver({ generation, name })
  if (provided) return provided as ResolverFor<TName>

  requirePlugin(name)
  const plugin = generation.plugins.get(name)
  // For a `requirePlugin` that knows a plugin the generation does not hold.
  if (!plugin) throw pluginNotFoundError({ pluginName: name })

  return readOwnResolver({ generation, plugin }) as ResolverFor<TName>
}

/**
 * Sets the resolver of the plugin being set up: its own merged over the default resolver, or the default resolver.
 *
 * Warns when {@link readResolver} already handed out a default resolver for this plugin, such as to a plugin that ran
 * before its `setup`: that copy does not follow this resolver, and its name reservations stay apart from it.
 */
export function setResolver({
  generation,
  plugin,
  resolver,
}: {
  generation: GenerationState
  plugin: NormalizedPlugin
  resolver: ResolverInput | undefined
}): Resolver {
  const { name } = plugin
  const handedOut = plugin.resolver
  if (!resolver) return (plugin.resolver = handedOut ?? defaultResolver({ generation, name }))

  if (handedOut) {
    Diagnostics.report({
      code: Diagnostics.code.pluginWarning,
      severity: 'warning',
      plugin: name,
      message: `The resolver of "${name}" was read with \`getResolver\` before "${name}" set its own, so that reader keeps the default resolver.`,
      help: `Read \`ctx.getResolver('${name}')\` in a template or a later hook, once "${name}" is set up.`,
    })
  }

  return (plugin.resolver = Resolver.merge(defaultResolver({ generation, name }), resolver))
}

/**
 * Provides a resolver under a shared name. The highest `priority` wins, and on a tie the first one stays.
 */
export function registerProvided({
  generation,
  plugin,
  name,
  resolver,
  priority = 0,
}: {
  generation: GenerationState
  plugin: string
  name: string
  resolver: () => Resolver
  priority?: number | undefined
}): void {
  if (generation.config.plugins.some((other) => other.meta.name === name)) {
    throw new Diagnostics.Error({
      code: Diagnostics.code.pluginFailed,
      severity: 'error',
      plugin,
      message: `"${plugin}" provides a resolver under the name "${name}", which is a plugin in the config, so it would replace that plugin's resolver.`,
      help: 'Provide a shared name that no plugin uses, such as `types`.',
    })
  }
  const current = generation.provided.get(name)
  if (!current || priority > current.priority) generation.provided.set(name, { priority, factory: resolver })
}
