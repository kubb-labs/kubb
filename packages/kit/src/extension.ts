import type { PossiblePromise } from '@internals/utils'
import type { Macro } from '@kubb/ast'
import {
  type AdapterFactory,
  type AdapterType,
  defineExtension as coreDefineExtension,
  type KubbHooks,
  type KubbPluginSetupContext,
  type Plugin,
  type PluginDefinition,
  type PluginFactory,
  type PluginType,
  type PluginVisitContext,
} from '@kubb/core'
import { type AdapterDefinition, createSpecAdapter } from './adapter/specAdapter.ts'
import { type PluginParts, toPluginSetup } from './setup.ts'
import type { KitVisitContext } from './types.ts'
import { toKitVisitContext } from './visitor.ts'

const define = coreDefineExtension as (definition: unknown) => unknown

type AnyHook = (...args: Array<never>) => unknown

/**
 * The setup context of a plugin defined with kit's `defineExtension`.
 */
export type KitSetupContext<TFactory extends PluginType = PluginType> = KubbPluginSetupContext<TFactory>

/**
 * The hooks that get only event data in core, with `ctx` as their last argument. `kubb:generate:*` already gets the template
 * context.
 */
type KitEventHooks<TContext> = {
  [TName in Exclude<keyof KubbHooks, `kubb:generate:${string}`>]?: (...args: [...KubbHooks[TName], ctx: TContext]) => void | Promise<void>
}

/**
 * Core's plugin definition, with a `setup` that returns {@link PluginParts}.
 */
export type KitPluginDefinition<TFactory extends PluginType = PluginType> = Omit<PluginDefinition<TFactory>, 'setup' | 'hooks'> & {
  hooks?: Pick<NonNullable<Plugin<TFactory>['hooks']>, Extract<keyof KubbHooks, `kubb:generate:${string}`>> & KitEventHooks<KitVisitContext<TFactory>>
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

// Core passes the plugin's visit context as the last argument of every hook.
function addGetResolver(hooks: Record<string, unknown> = {}): Record<string, AnyHook | undefined> {
  const entries = Object.entries(hooks as Record<string, AnyHook | undefined>).map(([name, hook]) => {
    if (!hook) return [name, hook]

    return [
      name,
      (...args: Array<never>) => {
        toKitVisitContext(args.at(-1) as unknown as PluginVisitContext)

        return hook(...args)
      },
    ]
  })

  return Object.fromEntries(entries)
}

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
 */
export const defineExtension = ((definition: { kind: string } & Partial<KitPluginDefinition>) => {
  if (definition.kind === 'adapter') return defineAdapter(definition as unknown as AdapterDefinition)

  return define({
    ...definition,
    hooks: addGetResolver(definition.hooks),
    async setup(options: object, ctx: KubbPluginSetupContext) {
      return toPluginSetup({ ctx, returned: await definition.setup?.(options, ctx) })
    },
  })
}) as KitDefineExtension
