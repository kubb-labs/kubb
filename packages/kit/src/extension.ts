import type { PossiblePromise } from '@internals/utils'
import type { Macro, OperationNode, SchemaNode } from '@kubb/ast'
import {
  type AdapterFactory,
  type AdapterType,
  defineExtension as coreDefineExtension,
  type ExtensionMeta,
  type KubbHooks,
  type KubbPluginSetupContext,
  type ParserDefinition as CoreParserDefinition,
  type ParserFactory,
  type Plugin,
  type PluginDefinition,
  type PluginFactory,
  type PluginType,
  type PluginVisitContext,
  type PluginVisitHooks,
} from '@kubb/core'
import { type AdapterDefinition, createSpecAdapter } from './adapter/specAdapter.ts'
import { slot } from './composables.ts'
import {
  addSetupMethods,
  type AnyHook,
  type DefineBuildForm,
  type DeprecatedSetupMethods,
  recordDeprecatedForm,
  reportResolverList,
  type ReturnedOptions,
  trackDeprecatedForms,
} from './deprecated.ts'
import { type OptionsSetup, type PluginParts, registerParts, toCoreSetup } from './setup.ts'
import type { KitVisitContext } from './types.ts'
import { generatorVisitor, toKitVisitContext } from './visitor.ts'

const define = coreDefineExtension as (definition: unknown) => unknown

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

/**
 * Core's parser definition, with a `setup` that returns the resolved options as `{ options }`.
 */
export type ParserDefinition<
  TOptions extends object = object,
  TMeta extends object = object,
  TNode = unknown,
  TResolvedOptions extends object = TOptions,
> = Omit<CoreParserDefinition<TOptions, TMeta, TNode, TResolvedOptions>, 'setup'> & {
  /**
   * Takes the user's options and returns the resolved options `parse` receives as `{ options }`, merged onto the user's
   * options. Without a return, `parse` receives the user's options.
   */
  setup?: OptionsSetup<TOptions, TResolvedOptions>
}

export type KitDefineExtension = (<TFactory extends PluginType = PluginType>(
  definition: { kind: 'plugin' } & KitPluginDefinition<TFactory>,
) => PluginFactory<TFactory>) &
  (<T extends AdapterType = AdapterType>(
    definition: { kind: 'adapter' } & AdapterDefinition<T>,
  ) => AdapterFactory<AdapterType<T['name'], T['options'] & WithMacros, T['resolvedOptions'], T['document']>>) &
  (<TOptions extends object = object, TMeta extends object = object, TNode = unknown, TResolvedOptions extends object = TOptions>(
    definition: { kind: 'parser' } & ParserDefinition<TOptions, TMeta, TNode, TResolvedOptions>,
  ) => ParserFactory<TOptions, TMeta, TNode>) &
  DefineBuildForm &
  // The plugin form again: when no form fits, TypeScript explains only the last one. It returns a plain
  // `PluginFactory`, because TypeScript drops a form that is identical to an earlier one.
  (<TFactory extends PluginType = PluginType>(definition: { kind: 'plugin' } & KitPluginDefinition<TFactory>) => PluginFactory)

// Core passes the plugin's visit context as the last argument of every hook but `kubb:plugin:setup`.
function addGetResolver(hooks: Record<string, unknown> = {}): Record<string, unknown> {
  const entries = Object.entries(hooks as Record<string, AnyHook | undefined>).map(([name, hook]) => {
    if (!hook || name === 'kubb:plugin:setup') return [name, hook]

    return [
      name,
      function (this: unknown, ...args: Array<never>) {
        toKitVisitContext(args.at(-1) as unknown as PluginVisitContext)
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
 * the templates through the visit hooks, before any visit hooks the plugin defines itself.
 *
 * For `kind: 'adapter'` and `kind: 'parser'`, `setup` returns only `{ options }`. An adapter takes `match` and `parse`. Kit
 * reads the spec, and every adapter gets a `macros` option. Adapters are experimental and can change in a minor release.
 */
export const defineExtension = ((definition: { kind: string } & Partial<KitPluginDefinition>) => {
  if (definition.kind === 'adapter' && !('build' in definition)) return defineAdapter(definition as unknown as AdapterDefinition)
  if (definition.kind === 'parser' && !('build' in definition)) {
    const { meta, setup } = definition as unknown as ParserDefinition

    return define({ ...definition, setup: toCoreSetup({ kind: 'parser', meta, setup }) })
  }
  if (definition.kind !== 'plugin') return define(definition)

  const visitor = generatorVisitor()
  const hooks = trackDeprecatedForms({ meta: definition.meta as ExtensionMeta, hooks: addGetResolver(definition.hooks) })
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

  return define({
    ...definition,
    hooks,
    async setup(options: object, kubb: KubbPluginSetupContext) {
      kubb.memo.set(slot.kit(kubb.plugin.name), true)
      // `kubb:plugin:setup` gets this same object, so it sees the methods too.
      const ctx = addSetupMethods(kubb)
      reportResolverList({ plugin: kubb.plugin.name, options })
      const returned = await definition.setup?.call(ctx, options, ctx)
      if (returned === undefined || returned === null || registerParts({ ctx, returned })) return undefined

      recordDeprecatedForm({ ctx, form: 'returnedOptions' })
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
  return defineExtension<TFactory>({
    kind: 'plugin',
    ...definition,
    setup(options, kubb) {
      recordDeprecatedForm({ ctx: kubb, form: 'definePlugin' })

      return definition.setup?.call(this, options, kubb)
    },
  })
}
