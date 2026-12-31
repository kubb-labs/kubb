import type { Macro } from '@kubb/ast'
import { type AdapterFactory, type AdapterType, defineExtension as definePlugin, type PluginDefinition, type PluginFactory, type PluginType } from '@kubb/core'
import { renderJsx } from '@kubb/renderer-jsx'
import { isKubbElement } from '@kubb/renderer-jsx/jsx-runtime'
import { type AdapterDefinition, createSpecAdapter } from '../adapter/spec-adapter.ts'

export type KitDefineExtension = (<TFactory extends PluginType = PluginType>(
  definition: { kind: 'plugin' } & PluginDefinition<TFactory>,
) => PluginFactory<TFactory>) &
  (<T extends AdapterType = AdapterType>(
    definition: { kind: 'adapter' } & AdapterDefinition<T>,
  ) => AdapterFactory<AdapterType<T['name'], T['options'] & WithMacros, T['resolvedOptions'], T['document']>>) &
  // The plugin form again: when no form fits, TypeScript explains only the last one. It returns a plain
  // `PluginFactory`, because TypeScript drops a form that is identical to an earlier one.
  (<TFactory extends PluginType = PluginType>(definition: { kind: 'plugin' } & PluginDefinition<TFactory>) => PluginFactory)

type WithMacros = { macros?: ReadonlyArray<Macro> | undefined }

function defineAdapter(definition: AdapterDefinition): AdapterFactory {
  const create = (options: AdapterType['options'] = {}) => createSpecAdapter({ definition, options })

  return Object.assign(create, { kind: 'adapter' as const, meta: definition.meta })
}

// What a template returned, with JSX rendered to files.
const renderer = (output: unknown): unknown => (isKubbElement(output) ? renderJsx(output) : output)

/**
 * Core's `defineExtension` for `kind: 'plugin'`, with JSX as what a template can return. `setup` returns the plugin's
 * parts, and core applies the macros and filters and renders the templates.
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
export const defineExtension = ((definition: { kind: string } & Partial<PluginDefinition>) => {
  if (definition.kind === 'adapter') return defineAdapter(definition as unknown as AdapterDefinition)

  return definePlugin({ renderer, ...(definition as { kind: 'plugin' } & PluginDefinition) })
}) as KitDefineExtension
