---
layout: doc
title: Plugins - Define a Kubb plugin with defineExtension
description: 'Define a Kubb plugin with defineExtension and kind plugin: meta, dependencies, setup, and the setup context that registers templates.'
outline:
  - 2
  - 3
order: 1
navigation:
  title: Plugins
  icon: i-iconoir-ev-plug
---

# Plugins

A plugin generates code from the AST. Define one with [`defineExtension`](/docs/5.x/reference/kit/extensions#define-extension) and `kind: 'plugin'`: `setup` registers [templates](/docs/5.x/reference/kit/templates), a [resolver](/docs/5.x/reference/kit/resolvers), and macros, and sets the options templates read as `ctx.options` with `setOptions`. It returns nothing, and without a call to `setOptions` the plugin keeps the user's options. [Create a Kubb plugin](/docs/5.x/tutorials/creating-plugins) builds one step by step.

## Plugin definition {#plugin-definition}

Besides [`meta`](/docs/5.x/reference/kit/extensions#meta) and the [factory statics](/docs/5.x/reference/kit/extensions#factory-statics), a plugin takes these fields:

| Field          | Type                                                                       | Required | Description                                                           |
| -------------- | -------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------- |
| `setup`        | `(options, kubb: KitSetupContext) => TResolvedOptions`                     | No       | Runs once per build, before `kubb:plugin:setup`. Can be `async`.      |
| `dependencies` | [`ExtensionDependencies`](/docs/5.x/reference/kit/extensions#dependencies) | No       | Plugins this one builds on.                                           |
| `enforce`      | `'pre' \| 'post'`                                                          | No       | Runs the plugin before or after others. Dependencies still run first. |
| `hooks`        | `{ [hook]: handler }`                                                      | No       | Handlers for any [lifecycle hook](/docs/5.x/reference/kit/hooks).     |

```typescript [plugin-example.ts]
import { addTemplate, createResolver, defineExtension, defineTemplate, type PluginType, setOptions, setResolver } from 'kubb/kit'

type PluginExample = PluginType<'plugin-example', { prefix?: string }, { prefix: string }>
const resolver = createResolver({ pluginName: 'plugin-example' })
const template = defineTemplate({ kind: 'Operation', render: () => [] })

export const pluginExample = defineExtension<PluginExample>({
  kind: 'plugin',
  meta: { name: 'plugin-example', version: '1.0.0' },
  setup(options) {
    setResolver(resolver)
    addTemplate(template)
    setOptions<PluginExample>({ prefix: options.prefix ?? '' })
  },
})
```

`PluginType<TName, TOptions, TResolvedOptions, TResolver, TPrinter>` from `kubb/kit` types the plugin: what users pass, what `setup` sets with `setOptions`, `ctx.resolver` (default `Resolver`), and `ctx.printer`. Core's `PluginType` takes only the first three.

## Setup context {#setup-context}

`KitSetupContext` is the `kubb` argument of `setup`, the `ctx` of `kubb:plugin:setup`, `this` in both, and `useKubb()` there. Each member is also a composable from `kubb/kit`, so helpers that `setup` calls can use them, also after an `await`.

| Member                        | Signature                                 | Purpose                                                                                                    |
| ----------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `addTemplate`                 | `(template, { renderer? }?) => void`      | Registers a [template](/docs/5.x/reference/kit/templates).                                                 |
| `setResolver`                 | `(resolver: ResolverInput) => void`       | Registers the plugin's [resolver](/docs/5.x/reference/kit/resolvers), a patch, or a list of them.          |
| `addMacro`                    | `(...macros: Array<Macro>) => void`       | Adds [macros](/docs/5.x/reference/kit/ast#macros), such as the user's `macros` option.                     |
| `setPrinter`                  | `(factory) => void`                       | Registers the [printer](#printer).                                                                         |
| `provide`                     | `(name, factory, { priority? }?) => void` | Offers a resolver under a [shared name](#provide).                                                         |
| `setOptions`                  | `(options: ResolvedOptions) => void`      | Sets the resolved options, merged onto the user's options.                                                 |
| `injectFile`                  | `(file: UserFileNode) => void`            | Adds a file outside generation, or copies a template from an absolute `copy` path.                         |
| `requirePlugin`               | `(name: string) => Plugin`                | Returns a plugin, or fails with `KUBB_PLUGIN_NOT_FOUND`.                                                   |
| `memo`                        | `(key: string, compute: () => T) => T`    | Computes a value once per build, shared across plugins. `memo.get`, `.set`, and `.has` access it directly. |
| `document`                    | `unknown`                                 | The parsed source document, such as the bundled OpenAPI document, or `null` without an adapter.            |
| `plugin`, `config`, `options` | `{ name, meta }`, `Config`, `TOptions`    | The plugin being set up, the resolved config (`useConfig()`), and the user's options (`useOptions()`).     |

> [!WARNING]
> `addTemplate`, `setResolver`, `addMacro`, `setPrinter`, and `provide` work only in a plugin defined with `defineExtension` from `kubb/kit`. `setOptions()`, `useOptions()`, and `injectFile()` work only in `setup` and `kubb:plugin:setup`, and throw [`KUBB_NO_CONTEXT`](/docs/5.x/reference/diagnostics#kubb-no-context) anywhere else. [Composables](/docs/5.x/reference/kit/context#composables) lists where the others work.

### Printer {#printer}

`setPrinter(factory)` registers the printer templates get as `ctx.printer`. Kit calls the factory with the printer context as argument, `this`, and `useKubb()`, once per build and once per matching `override`. Type an exported factory with `PrinterFactory<PluginType>` to infer its `PrinterContext`.

```typescript [plugin-example.ts]
import { definePrinter, setPrinter } from 'kubb/kit'

const printerExample = definePrinter((options: { name?: string }) => ({ name: 'example', options, nodes: { string: () => 'string' } }))

setPrinter<PluginExample>(() => printerExample())
// per-node options in a template: ctx.printer.with({ name: node.name }).print(node)
```

## Shared option types {#shared-option-types}

`PluginOptions` (what users pass, all optional) and `ResolvedPluginOptions` (what `setup` sets, with `include` and `exclude` possibly `undefined` and `group` possibly `null`) type the [options every plugin shares](/docs/5.x/reference/plugin-options): `output`, `group`, `include`, `exclude`, and `override`. Intersect them with the plugin's keys. The type argument is what an `override` entry can set.

```typescript [types.ts]
import type { PluginOptions, ResolvedPluginOptions } from 'kubb/kit'

export type Options = PluginOptions<ResolvedOptions> & { prefix?: string }
export type ResolvedOptions = ResolvedPluginOptions<ResolvedOptions> & { prefix: string }
```

## Plugin naming {#plugin-naming}

| Surface            | Pattern                                          | Example            |
| ------------------ | ------------------------------------------------ | ------------------ |
| npm package        | `@<scope>/plugin-<name>` or `kubb-plugin-<name>` | `@kubb/plugin-zod` |
| `meta.name`        | `plugin-<name>`                                  | `'plugin-zod'`     |
| Factory            | `plugin<Name>`                                   | `pluginZod`        |
| Name constant      | `plugin<Name>Name`                               | `pluginZodName`    |
| `PluginType` alias | `Plugin<Name>`                                   | `PluginZod`        |

Type the constant with `satisfies`: `export const pluginZodName = 'plugin-zod' satisfies PluginZod['name']`.

## Less common cases {#less-common-cases}

### Provide {#provide}

`provide(name, factory, { priority })` offers a resolver under a shared name, which a template reads with [`from(name)`](/docs/5.x/reference/kit/templates#from) without naming its plugin: `provide('types', () => getResolver('plugin-types'))`.

- The provider with the highest `priority`, `0` by default, wins. On a tie, the first stays.
- Kit calls `factory` once, on first use, so it can call `getResolver`.
- A name a plugin in the config already uses fails with `KUBB_PLUGIN_FAILED`.
- `getResolver(name)` returns the provider's resolver unchanged, for plain names without imports.

To type `getResolver` and `from(name)`, add the plugin to `Kubb.PluginRegistry` and each provided name to `Kubb.ProvideRegistry`:

```typescript
declare global {
  namespace Kubb {
    interface PluginRegistry {
      'plugin-types': PluginTypes
    }
    interface ProvideRegistry {
      types: ResolverTypes
    }
  }
}
```

### Memo caches {#memo-cache}

`this.memo(key, compute)` in a resolver computes each value once per build. To type its value, register the key's `prefix:` and value type in `Kubb.MemoRegistry`. Outside a build, `memo(store, key, compute)` caches in a store the caller owns: a `Map`, a `WeakMap`, or `memo.create()`, which frees an entry with its key under `{ weak: true }` and empties when full under `{ max }`.

```typescript [patterns.ts]
import { memo } from 'kubb/kit'

const patterns = memo.create<string, RegExp>({ max: 1000 })
export const toRegExp = (pattern: string) => memo(patterns, pattern, () => new RegExp(pattern))
```
