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

A plugin generates code from the AST. Define one with [`defineExtension`](/docs/5.x/reference/kit/extensions#define-extension) and `kind: 'plugin'`. Its `setup` takes the user's options and returns one object with the plugin's [parts](#plugin-parts), such as its options, [resolver](/docs/5.x/reference/kit/resolvers), and [templates](/docs/5.x/reference/kit/templates). [Create a Kubb plugin](/docs/5.x/tutorials/creating-plugins) builds one step by step.

## Plugin definition {#plugin-definition}

Besides [`meta`](/docs/5.x/reference/kit/extensions#meta) and the [factory statics](/docs/5.x/reference/kit/extensions#factory-statics), a plugin takes these fields:

| Field          | Type                                                                       | Required | Description                                                                                   |
| -------------- | -------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------------- |
| `setup`        | `(options, kubb: KitSetupContext) => PossiblePromise<PluginParts \| void>` | No       | Returns the plugin's [parts](#plugin-parts). Runs once per build, before `kubb:plugin:setup`. |
| `dependencies` | [`ExtensionDependencies`](/docs/5.x/reference/kit/extensions#dependencies) | No       | Plugins this one builds on.                                                                   |
| `enforce`      | `'pre' \| 'post'`                                                          | No       | Deprecated. Runs the plugin before or after others. Dependencies still run first.             |
| `hooks`        | `{ [hook]: handler }`                                                      | No       | Deprecated. Handlers for any [lifecycle hook](/docs/5.x/reference/kit/hooks).                 |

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

`PluginType<TName, TOptions, TResolvedOptions, TResolver, TPrinter>` from `kubb/kit` types the plugin: what users pass, the `options` that `setup` returns, `ctx.resolver` (default `Resolver`), and `ctx.printer`. Core's `PluginType` takes only the first three.

## Plugin parts {#plugin-parts}

`setup` returns one object, typed as `PluginParts`. Every part is optional, but the object needs `options`, `templates`, or `finalize`. When `setup` returns nothing, the plugin keeps the user's options.

| Part        | Type                                                           | Description                                                                                                                                                    |
| ----------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `options`   | `ResolvedOptions`                                              | The resolved options, which templates read as `ctx.options`. Kubb merges them onto the user's options.                                                         |
| `resolver`  | `Resolver \| ResolverPatch`                                    | The plugin's [resolver](/docs/5.x/reference/kit/resolvers), such as `Resolver.merge(resolverExample, options.resolver)`, or a patch over the default resolver. |
| `macros`    | `Array<Macro>`                                                 | The [macros](/docs/5.x/reference/kit/ast#macros) that rewrite nodes for this plugin, such as the user's `macros` option.                                       |
| `printer`   | `PrinterFactory`                                               | Builds the [printer](#printer) templates get as `ctx.printer`.                                                                                                 |
| `templates` | `Array<Template>`                                              | The [templates](/docs/5.x/reference/kit/templates) that write the plugin's files, in this order.                                                               |
| `provides`  | `{ [name]: { resolver: (own) => Resolver, priority? } }`       | Resolvers other plugins read by a [shared name](#provide).                                                                                                     |
| `files`     | `Array<UserFileNode>`                                          | Files Kubb adds outside generation. A file with an absolute `copy` path is copied from there.                                                                  |
| `finalize`  | `(files, ctx) => PossiblePromise<Array<UserFileNode> \| void>` | Adds files after every plugin ran. See [`finalize`](#finalize).                                                                                                |

Kubb skips `false`, `null`, and `undefined`, both as a part and in a list, so a condition fits: `templates: [schemaTemplate, options.operations && operationTemplate]`. Any other wrong value fails with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/5.x/reference/diagnostics#kubb-invalid-plugin-options).

> [!NOTE]
> TypeScript does not report an unknown key in the returned object. Kubb warns about it, and reads the whole object as the plugin's options. Kubb does the same for parts without `options`, `templates`, or `finalize`.

### `finalize` {#finalize}

`finalize` runs once per build, after every plugin's templates and before Kubb writes. It gets every file of the build and the [visit context](/docs/5.x/reference/kit/context), and returns the files to add, such as an index or a manifest. It needs Kubb 5.45.3 or later, and replaces a `kubb:plugins:end` listener in `hooks`, which Kubb v6 removes:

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
- `ctx.getPlugin(name)` returns another plugin of the build with its resolved options.
- When it throws, Kubb reports [`KUBB_PLUGIN_FAILED`](/docs/5.x/reference/diagnostics#kubb-plugin-failed) for its plugin, and the other plugins still write their files.
- In v5, the barrels of `pluginBarrel()` leave out a file that `finalize` returns. In v6 they include it.

### Printer {#printer}

`printer` is a factory. Kit calls it with the printer context, once per build and once per matching `override`. Type an exported factory with `PrinterFactory<PluginType>` to infer its `PrinterContext`.

The printer context has [`from`](/docs/5.x/reference/kit/templates#from). Pass it as a printer option, so a handler can import each name it prints. `from()` gives the plugin's own names, and `from('plugin-ts')` those of another plugin:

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

`KitSetupContext` is the second argument of `setup` and the `ctx` of `kubb:plugin:setup`.

| Member                        | Signature                              | Purpose                                                                                                    |
| ----------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `requirePlugin`               | `(name: string) => Plugin`             | Returns a plugin, or fails with `KUBB_PLUGIN_NOT_FOUND`.                                                   |
| `memo`                        | `(key: string, compute: () => T) => T` | Computes a value once per build, shared across plugins. `memo.get`, `.set`, and `.has` access it directly. |
| `document`                    | `unknown`                              | The parsed source document, such as the bundled OpenAPI document, or `null` without an adapter.            |
| `plugin`, `config`, `options` | `{ name, meta }`, `Config`, `TOptions` | The plugin being set up, the resolved config, and the user's options.                                      |

[Context](/docs/5.x/reference/kit/context#where-code-runs) lists what the other hooks get.

## Shared option types {#shared-option-types}

`PluginOptions` (what users pass, all optional) and `ResolvedPluginOptions` (what `setup` returns as `options`, with `include` and `exclude` possibly `undefined` and `group` possibly `null`) type the [options every plugin shares](/docs/5.x/reference/plugin-options): `output`, `group`, `include`, `exclude`, and `override`. Intersect them with the plugin's keys. The type argument is what an `override` entry can set.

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

Deprecated, removed in Kubb v6. [Read the plugin by its name](/docs/5.x/reference/deprecations#provides) instead.

The `provides` part offers a resolver under a shared name, which a template reads with [`ctx.from(name)`](/docs/5.x/reference/kit/templates#from) without naming its plugin: `{ options, provides: { types: { resolver: (own) => own } } }`.

- The provider with the highest `priority`, `0` by default, wins. On a tie, the first stays.
- `resolver` gets the plugin's own resolver, the one its templates read as `ctx.resolver`. Kit calls it once, on first use.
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

`this.memo(key, compute)` in a resolver computes each value once per build. To type its value, register the key's `prefix:` and value type in `Kubb.MemoRegistry`. Outside a build, `memo(store, key, compute)` caches in a store the caller owns: a `Map`, a `WeakMap`, or `memo.create()`, which frees an entry with its key under `{ weak: true }` and empties when full under `{ max }`.

```typescript [patterns.ts]
import { memo } from 'kubb/kit'

const patterns = memo.create<string, RegExp>({ max: 1000 })
export const toRegExp = (pattern: string) => memo(patterns, pattern, () => new RegExp(pattern))
```
