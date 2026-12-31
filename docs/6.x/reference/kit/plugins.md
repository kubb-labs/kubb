---
layout: doc
title: Plugins - Define a Kubb plugin with defineExtension
description: 'Define a Kubb plugin with defineExtension and kind plugin: meta, dependencies, the parts setup returns, such as templates, and the setup context.'
outline:
  - 2
  - 3
order: 1
navigation:
  title: Plugins
  icon: i-iconoir-ev-plug
---

# Plugins

A plugin generates code from the AST. Define one with [`defineExtension`](/docs/6.x/reference/kit/extensions#define-extension) and `kind: 'plugin'`. Its `setup` takes the user's options and returns the plugin's [parts](#plugin-parts).

> [!TIP]
> New to plugins? [Create a Kubb plugin](/docs/6.x/tutorials/creating-plugins) builds one step by step.

## Plugin definition {#plugin-definition}

Besides [`meta`](/docs/6.x/reference/kit/extensions#meta) and the [factory statics](/docs/6.x/reference/kit/extensions#factory-statics), a plugin takes these optional fields:

::field-group

:::field{name="setup" type="(options, ctx: KubbPluginSetupContext) => PossiblePromise<PluginParts | void>"}
Returns the plugin's [parts](#plugin-parts). Runs once per build, in plugin order.
:::

:::field{name="dependencies" type="ExtensionDependencies"}
The [plugins this one builds on](/docs/6.x/reference/kit/extensions#dependencies). Kubb runs them first.
:::

:::field{name="renderer" type="(output: unknown) => unknown"}
Turns what a template returned into files. `defineExtension` from `kubb/kit` sets the JSX renderer, so leave it out.
:::

::

```typescript [plugin-example.ts]
import { createResolver, defineExtension, defineTemplate, type PluginType } from 'kubb/kit'

type PluginExample = PluginType<'plugin-example', { prefix?: string }, { prefix: string }>
const resolver = createResolver({ pluginName: 'plugin-example' })
const template = defineTemplate({ kind: 'Operation', render: () => [] })

export const pluginExample = defineExtension<PluginExample>({
  kind: 'plugin',
  meta: { name: 'plugin-example', version: '1.0.0' },
  setup({ prefix = '' }) {
    return {
      options: { prefix },
      resolver,
      templates: [template],
    }
  },
})
```

`PluginType` from `kubb/kit` types the plugin. Its type arguments, in order:

| Argument           | Types                                 |
| ------------------ | ------------------------------------- |
| `TName`            | The plugin name                       |
| `TOptions`         | What users pass                       |
| `TResolvedOptions` | The `options` that `setup` returns    |
| `TResolver`        | `ctx.resolver`, by default `Resolver` |
| `TPrinter`         | `ctx.printer`                         |

Core's `PluginType` takes the same five.

## Plugin parts {#plugin-parts}

`setup` returns one object, typed as `PluginParts`. It needs `options`, `templates`, `files`, or `finalize`, and every other part is optional. When `setup` returns nothing, the plugin keeps the user's options.

::field-group

:::field{name="options" type="ResolvedOptions"}
The resolved options, merged onto the user's. Templates read them as `ctx.options`.
:::

:::field{name="resolver" type="Resolver | ResolverPatch"}
The plugin's [resolver](/docs/6.x/reference/kit/resolvers), or a patch over the default one.
:::

:::field{name="macros" type="Array<Macro>"}
The [macros](/docs/6.x/reference/kit/ast#macros) that rewrite nodes for this plugin.
:::

:::field{name="printer" type="PrinterFactory"}
Builds the [printer](#printer) that templates get as `ctx.printer`.
:::

:::field{name="templates" type="Array<Template>"}
The [templates](/docs/6.x/reference/kit/templates) that write the plugin's files, in this order.
:::

:::field{name="provides" type="{ [name]: { resolver: (own) => Resolver, priority? } }"}
Resolvers other plugins read by a [shared name](#provide).
:::

:::field{name="files" type="Array<UserFileNode>"}
Files Kubb adds outside generation. A file with an absolute `copy` path is copied from there.
:::

:::field{name="finalize" type="(files, ctx) => PossiblePromise<Array<UserFileNode> | void>"}
[Adds files](#finalize) after every plugin ran.
:::

::

- To apply the user's options, return `Resolver.merge(resolverExample, options.resolver)` and `options.macros`.
- Kubb skips `false`, `null`, and `undefined`, as a part and in a list. A condition fits: `templates: [schemaTemplate, options.operations && operationTemplate]`.

> [!WARNING]
> An unknown key, any other wrong value, or an object without `options`, `templates`, `files`, or `finalize` fails with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options). TypeScript does not report an unknown key.

### `finalize` {#finalize}

`finalize` runs once per build, after every plugin's templates and before Kubb writes. It gets every file of the build and the [template context](/docs/6.x/reference/kit/context), and returns the files to add, such as an index or a manifest:

```typescript [plugin-manifest.ts]
import { ast, defineExtension } from 'kubb/kit'

export const pluginManifest = defineExtension({
  kind: 'plugin',
  meta: { name: 'plugin-manifest', version: '1.0.0' },
  setup() {
    return {
      finalize(files, ctx) {
        const paths = files.map((file) => file.path).join('\n')

        return [{ baseName: 'files.txt', path: `${ctx.root}/files.txt`, sources: [ast.factory.createSource({ nodes: [ast.factory.createText(paths)] })] }]
      },
    }
  },
})
```

- A returned file merges into a file with the same path.
- Plugins finalize in plugin order, so a later plugin sees the files an earlier one returned.
- Kubb writes the barrels after every plugin, so the barrels include the files that the plugins return.
- `finalize` also runs for a config without an adapter.
- When it throws, Kubb reports [`KUBB_PLUGIN_FAILED`](/docs/6.x/reference/diagnostics#kubb-plugin-failed) for its plugin. The other plugins still write their files.

### Printer {#printer}

`printer` is a factory. Kubb calls it with the `PrinterContext`, the template context without `printer`, once per build and once per matching `override`.

- Pass [`from`](/docs/6.x/reference/kit/templates#from) of that context as a printer option, so a handler can import each name it prints.
- `from()` gives the plugin's own names, and `from('plugin-ts')` those of another plugin.
- Type an exported factory with `PrinterFactory<PluginType>` to infer its `PrinterContext`.

```typescript [plugin-example.ts]
import { ast, defineExtension, definePrinter, type PrinterContext } from 'kubb/kit'

type PrinterExample = ast.PrinterFactoryOptions<'example', { from: PrinterContext['from']; name?: string }, string>

const printerExample = definePrinter<PrinterExample>((options) => ({
  name: 'example',
  options,
  nodes: {
    ref(node) {
      const { name, import: schemaImport } = this.options.from().resolver.name(ast.ref.getName(node) ?? '')
      if (schemaImport) this.import(schemaImport)

      return name
    },
  },
}))

export const pluginExample = defineExtension({
  kind: 'plugin',
  meta: { name: 'plugin-example' },
  setup: () => ({
    printer: ({ from }) => printerExample({ from }),
    templates: [template],
  }),
})
// per-node options in a template: ctx.printer.with({ name: node.name }).print(node)
```

## Setup context {#setup-context}

`KubbPluginSetupContext`, the second argument of `setup`, only reads the build. To set options or add files, return [parts](#plugin-parts).

| Member          | Signature                              | Purpose                                                                                    |
| --------------- | -------------------------------------- | ------------------------------------------------------------------------------------------ |
| `requirePlugin` | `(name: string) => Plugin`             | Returns a plugin, or fails with `KUBB_PLUGIN_NOT_FOUND`                                    |
| `memo`          | `(key: string, compute: () => T) => T` | Computes a value once per build, shared across plugins                                     |
| `document`      | `unknown`                              | The parsed source, such as the bundled OpenAPI document, or `undefined` without an adapter |
| `plugin`        | `{ name, meta }`                       | The plugin being set up                                                                    |
| `config`        | `Config`                               | The resolved config                                                                        |
| `options`       | `TOptions`                             | The user's options                                                                         |

`memo.get`, `memo.set`, and `memo.has` access the cache directly.

[Context](/docs/6.x/reference/kit/context#where-code-runs) lists what the other plugin code gets.

## Shared option types {#shared-option-types}

Two types cover the [options every plugin shares](/docs/6.x/reference/plugin-options): `output`, `group`, `include`, `exclude`, and `override`. Intersect them with the plugin's keys:

- `PluginOptions` types what users pass. Every key is optional.
- `ResolvedPluginOptions` types the `options` that `setup` returns. `include` and `group` can be `undefined`.

The type argument is what an `override` entry can set.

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

The `provides` part offers a resolver under a shared name: `{ options, provides: { types: { resolver: (own) => own } } }`. A template reads it with [`ctx.from(name)`](/docs/6.x/reference/kit/templates#from), without naming its plugin.

- The provider with the highest `priority`, `0` by default, wins. On a tie, the first stays.
- `resolver` gets the plugin's own resolver, the one its templates read as `ctx.resolver`. Kubb calls it once, on first use.
- A name a plugin in the config already uses fails with `KUBB_PLUGIN_FAILED`.
- `ctx.getResolver(name)` returns the provider's resolver unchanged, for plain names without imports.

To type `ctx.getResolver` and `ctx.from(name)`, add the plugin to `Kubb.PluginRegistry` and each provided name to `Kubb.ProvideRegistry`:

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

`this.memo(key, compute)` in a resolver computes each value once per build. To type its value, register the key's `prefix:` and value type in `Kubb.MemoRegistry`.

Outside a build, `memo(store, key, compute)` caches in a store the caller owns:

- A `Map` or a `WeakMap`.
- `memo.create({ weak: true })`, which frees an entry with its key.
- `memo.create({ max })`, which empties when full.

```typescript [patterns.ts]
import { memo } from 'kubb/kit'

const patterns = memo.create<string, RegExp>({ max: 1000 })
export const toRegExp = (pattern: string) => memo(patterns, pattern, () => new RegExp(pattern))
```
