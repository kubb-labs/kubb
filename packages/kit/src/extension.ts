import type { PossiblePromise } from '@internals/utils'
import type { Macro, OperationNode, SchemaNode } from '@kubb/ast'
import {
  type AdapterFactory,
  type AdapterType,
  defineExtension as coreDefineExtension,
  type ExtensionMeta,
  type KubbHooks,
  type KubbPluginSetupContext,
  type Plugin,
  type PluginDefinition,
  type PluginFactory,
  type PluginType,
  type PluginVisitHooks,
} from '@kubb/core'
import { type AdapterDefinition, createSpecAdapter } from './adapter/specAdapter.ts'
import { slot, visitContextOf } from './composables.ts'
import { addSetupMethods, type DefineBuildForm, type DeprecatedSetupMethods, reportHooks, reportResolverList, type ReturnedOptions } from './deprecated.ts'
import { type OptionsSetup, type PluginParts, registerParts, runFinalize, toCoreSetup } from './setup.ts'
import type { KitVisitContext } from './types.ts'
import { generatorVisitor, toKitVisitContext } from './visitor.ts'

const define = coreDefineExtension as (definition: unknown) => unknown

type AnyHook = (...args: Array<never>) => unknown

/**
 * The setup context of a plugin defined with kit's `defineExtension`: core's setup context plus kit's deprecated setup
 * functions as methods.
 */
export type KitSetupContext<TFactory extends PluginType = PluginType> = KubbPluginSetupContext<TFactory> & DeprecatedSetupMethods

/**
 * Core's visit hooks, with a `ctx` that also has `getResolver`.
 */
type KitVisitHooks<TContext> = {
  'kubb:plugin:visit:start'?(this: TContext, ctx: TContext): void | Promise<void>
  'kubb:plugin:visit:schema'?(this: TContext, node: SchemaNode, ctx: TContext): void | Promise<void>
  'kubb:plugin:visit:operation'?(this: TContext, node: OperationNode, ctx: TContext): void | Promise<void>
  'kubb:plugin:visit:end'?(this: TContext, ctx: TContext): void | Promise<void>
}

/**
 * The hooks that get only event data in core, with `ctx` as their last argument. `kubb:generate:*` already gets the template
 * context.
 */
type KitEventHooks<TContext> = {
  [TName in Exclude<keyof KubbHooks, 'kubb:plugin:setup' | `kubb:generate:${string}`>]?: (...args: [...KubbHooks[TName], ctx: TContext]) => void | Promise<void>
}

/**
 * Core's plugin definition, with a `setup` that returns {@link PluginParts}.
 */
export type KitPluginDefinition<TFactory extends PluginType = PluginType> = Omit<PluginDefinition<TFactory>, 'setup' | 'hooks'> & {
  /**
   * @deprecated Return `templates` and `finalize` from `setup`. Removed in Kubb v6.
   */
  hooks?: Pick<Plugin<TFactory>['hooks'], Extract<keyof KubbHooks, `kubb:generate:${string}`>> &
    KitEventHooks<KitVisitContext<TFactory>> &
    KitVisitHooks<KitVisitContext<TFactory>> & {
      'kubb:plugin:setup'?(this: KitSetupContext<TFactory>, ctx: KitSetupContext<TFactory>): void | Promise<void>
    }
  /**
   * Takes the user's options and returns the plugin's {@link PluginParts}. Without a return, the plugin keeps the user's
   * options.
   *
   * Returning the resolved options themselves is deprecated: return them as `options`. Removed in Kubb v6.
   */
  setup?(
    this: KitSetupContext<TFactory>,
    options: TFactory['options'],
    kubb: KitSetupContext<TFactory>,
  ): PossiblePromise<PluginParts<TFactory> | ReturnedOptions<TFactory['resolvedOptions']> | void>
}

export type KitDefineExtension = (<TFactory extends PluginType = PluginType>(
  definition: { kind: 'plugin' } & KitPluginDefinition<TFactory>,
) => PluginFactory<TFactory>) &
  (<T extends AdapterType = AdapterType>(
    definition: { kind: 'adapter' } & AdapterDefinition<T>,
  ) => AdapterFactory<AdapterType<T['name'], T['options'] & WithMacros, T['resolvedOptions'], T['document']>>) &
  DefineBuildForm &
  // The plugin form again: when no form fits, TypeScript explains only the last one. It returns a plain
  // `PluginFactory`, because TypeScript drops a form that is identical to an earlier one.
  (<TFactory extends PluginType = PluginType>(definition: { kind: 'plugin' } & KitPluginDefinition<TFactory>) => PluginFactory)

// Core passes the plugin's visit context as the last argument of every hook but `kubb:plugin:setup`.
function addGetResolver(hooks: Record<string, unknown> = {}): Record<string, AnyHook | undefined> {
  const entries = Object.entries(hooks as Record<string, AnyHook | undefined>).map(([name, hook]) => {
    if (!hook || name === 'kubb:plugin:setup') return [name, hook]

    return [
      name,
      function (this: unknown, ...args: Array<never>) {
        const ctx = visitContextOf(args)
        if (ctx) toKitVisitContext(ctx)

        return hook.apply(this, args)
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
 * Core's `defineExtension`. For `kind: 'plugin'`, `setup` returns {@link PluginParts}. Kit keeps the parts in memo and runs
 * the templates through the visit hooks, before any visit hooks the plugin defines itself. It runs `finalize` on
 * `kubb:plugins:end`.
 *
 * For `kind: 'adapter'`, `setup` returns only `{ options }`, and the adapter takes `match` and `parse`. Kit
 * reads the spec, and every adapter gets a `macros` option. Adapters are experimental and can change in a minor release.
 */
export const defineExtension = ((definition: { kind: string } & Partial<KitPluginDefinition>) => {
  if (definition.kind === 'adapter' && !('build' in definition)) return defineAdapter(definition as unknown as AdapterDefinition)
  // A deprecated parser's `setup` returns `{ options }`, as an adapter's does.
  if (definition.kind === 'parser' && !('build' in definition)) {
    const { meta, setup } = definition as unknown as { meta: ExtensionMeta; setup?: OptionsSetup }

    return define({ ...definition, setup: toCoreSetup({ kind: 'parser', meta, setup }) } as never)
  }
  if (definition.kind !== 'plugin') return define(definition)

  const visitor = generatorVisitor()
  const hooks = addGetResolver(definition.hooks)
  for (const name of Object.keys(visitor) as Array<keyof PluginVisitHooks>) {
    const own = hooks[name]
    const kit = visitor[name] as AnyHook
    hooks[name] = own
      ? async function (this: unknown, ...args: Array<never>) {
          await kit.apply(this, args)
          await own.apply(this, args)
        }
      : kit
  }

  // `finalize` runs before the plugin's own listener, as kit's visitor runs before its visit hooks.
  const pluginsEnd = hooks['kubb:plugins:end']
  hooks['kubb:plugins:end'] = async function (this: unknown, ...args: Array<never>) {
    await runFinalize(visitContextOf(args))
    await pluginsEnd?.apply(this, args)
  }

  return define({
    ...definition,
    hooks,
    async setup(options: object, kubb: KubbPluginSetupContext) {
      kubb.memo.set(slot.kit(kubb.plugin.name), true)
      // `kubb:plugin:setup` gets this same object, so it sees the methods too.
      const ctx = addSetupMethods(kubb)
      reportResolverList({ plugin: kubb.plugin.name, options })
      reportHooks({ plugin: kubb.plugin, hooks: definition.hooks })
      const returned = await definition.setup?.call(ctx, options, ctx)
      if (returned === undefined || returned === null || registerParts({ ctx, returned })) return undefined

      return returned
    },
  })
}) as KitDefineExtension

// Not in `deprecated.ts`, because this file already imports from it.
/**
 * Defines a plugin through kit's `defineExtension`, so it runs kit's visitor.
 *
 * @deprecated Use `defineExtension` with `kind: 'plugin'` instead. Removed in Kubb v6.
 */
export function definePlugin<TFactory extends PluginType = PluginType>(definition: KitPluginDefinition<TFactory>): PluginFactory<TFactory> {
  return defineExtension<TFactory>({ kind: 'plugin', ...definition })
}
