import type { PossiblePromise } from '@internals/utils'
import type { Macro } from '@kubb/ast'
import {
  type AdapterFactory,
  type AdapterType,
  defineExtension as coreDefineExtension,
  type KubbPluginSetupContext,
  type PluginDefinition,
  type PluginFactory,
  type PluginType,
} from '@kubb/core'
import { type AdapterDefinition, createSpecAdapter } from './adapter/specAdapter.ts'
import { type PluginParts, toPluginSetup } from './setup.ts'

const define = coreDefineExtension as (definition: unknown) => unknown

/**
 * The setup context of a plugin defined with kit's `defineExtension`.
 *
 * @example
 * ```ts
 * setup(options, ctx: KitSetupContext) {
 *   const hasTypes = ctx.config.plugins.some((plugin) => plugin.name === 'plugin-ts')
 *   return { options, templates: [hasTypes && typedClient] }
 * }
 * ```
 */
export type KitSetupContext<TFactory extends PluginType = PluginType> = KubbPluginSetupContext<TFactory>

/**
 * Core's plugin definition, with a `setup` that returns {@link PluginParts}.
 */
export type KitPluginDefinition<TFactory extends PluginType = PluginType> = Omit<PluginDefinition<TFactory>, 'setup'> & {
  /**
   * Runs once per build, in plugin order. Takes the user's options and returns the plugin's {@link PluginParts}. Without
   * a return, the plugin keeps the user's options.
   */
  setup?(options: TFactory['options'], ctx: KitSetupContext<TFactory>): PossiblePromise<PluginParts<TFactory> | void>
}

export type KitDefineExtension = (<TFactory extends PluginType = PluginType>(
  definition: { kind: 'plugin' } & KitPluginDefinition<TFactory>,
) => PluginFactory<TFactory>) &
  (<T extends AdapterType = AdapterType>(
    definition: { kind: 'adapter' } & AdapterDefinition<T>,
  ) => AdapterFactory<AdapterType<T['name'], T['options'] & WithMacros, T['resolvedOptions'], T['document']>>) &
  // The plugin form again: when no form fits, TypeScript explains only the last one. It returns a plain
  // `PluginFactory`, because TypeScript drops a form that is identical to an earlier one.
  (<TFactory extends PluginType = PluginType>(definition: { kind: 'plugin' } & KitPluginDefinition<TFactory>) => PluginFactory)

type WithMacros = { macros?: ReadonlyArray<Macro> }

function defineAdapter(definition: AdapterDefinition): AdapterFactory {
  const create = (options: AdapterType['options'] = {}) => createSpecAdapter({ definition, options })

  return Object.assign(create, { kind: 'adapter' as const, meta: definition.meta })
}

/**
 * Core's `defineExtension`. For `kind: 'plugin'`, `setup` returns {@link PluginParts}. Kit turns the parts into the
 * visitor core runs, which applies the macros and filters and renders the templates.
 *
 * For `kind: 'adapter'`, `setup` returns only `{ options }`, and the adapter takes `match` and `parse`. Kit
 * reads the spec, and every adapter gets a `macros` option. Adapters are experimental and can change in a minor release.
 *
 * @example A plugin
 * ```ts
 * export const pluginExample = defineExtension({
 *   kind: 'plugin',
 *   meta: { name: 'plugin-example', version: '1.0.0' },
 *   setup: (options: { path?: string }) => ({
 *     options: { output: { path: options.path ?? 'example' } },
 *     templates: [schemaTemplate],
 *   }),
 * })
 * ```
 *
 * @example An adapter
 * ```ts
 * export const adapterEvents = defineExtension({
 *   kind: 'adapter',
 *   meta: { name: 'events' },
 *   match: (value) => 'asyncapi' in value,
 *   parse({ document }) {
 *     const messages = document.entries('#/components/messages')
 *     return { schemas: messages.map(({ key, pointer }) => ast.factory.createSchema({ type: 'object', name: key, pointer })) }
 *   },
 * })
 * ```
 */
export const defineExtension = ((definition: { kind: string } & Partial<KitPluginDefinition>) => {
  if (definition.kind === 'adapter') return defineAdapter(definition as unknown as AdapterDefinition)

  return define({
    ...definition,
    async setup(options: object, ctx: KubbPluginSetupContext) {
      return toPluginSetup({ ctx, returned: await definition.setup?.(options, ctx) })
    },
  })
}) as KitDefineExtension
