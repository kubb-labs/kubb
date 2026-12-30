---
layout: doc
title: Shared plugin options - Output, filters, and resolvers
description: The output, group, include, exclude, override, resolver, and macros options of every Kubb plugin that writes files, with types and defaults.
outline:
  - 2
  - 3
order: 2
navigation:
  title: Shared plugin options
  icon: i-iconoir-settings
---

# Shared plugin options

Every plugin that writes files takes these options. Its options page lists only its defaults for them. Two plugins differ:

- `@kubb/plugin-barrel` takes none, and reads [`output.barrel`](#output-barrel).
- `@kubb/plugin-redoc` takes only `output.path`.

## output {#output}

::field-group

:::field{type="Output"}
Where and how the plugin writes files, such as `output: { path: 'models', barrel: { type: 'named' }, banner: '/* eslint-disable */' }`. Default: set by each plugin, such as `{ path: 'types', barrel: { type: 'named' } }` on `@kubb/plugin-ts`.
:::

:::field{name="output.path" type="string" required}
The plugin's folder or file, resolved inside the root `output.path`. Default: set by each plugin.
:::

:::field{name="output.mode" type="'directory' | 'file'"}
How the plugin lays out its files. Default: `'file'` when `output.path` has an extension, else `'directory'`. Set `'directory'` only for a folder name with a dot, such as `'clients.v2'`.
:::

:::field{name="output.footer" type="string | ((meta: BannerMeta) => string)"}
Text at the bottom of the same files as [`output.banner`](#output-banner), with the same values. Pair `banner: '/* eslint-disable */'` with `footer: '/* eslint-enable */'` to scope a lint disable to each file. Default: none.
:::

::

> [!WARNING]
> A passed `output` replaces the plugin default whole. Repeat `barrel` in it, or the plugin falls back to the root `output.barrel`, which defaults to `false`.

### output.mode {#output-mode}

::field-group

:::field{name="'directory'"}
One file per operation or schema under `output.path`, which [`group`](#group) can split into subfolders.
:::

:::field{name="'file'"}
Everything in one file, so `output.path` needs an extension, such as `'types.ts'`.
:::

::

### output.barrel {#output-barrel}

::field-group

:::field{type="{ type: 'all' | 'named', nested?: boolean, namespace?: boolean } | false"}
How the plugin's `index.ts` files re-export its output. Default: `{ type: 'named' }` in the plugin's default `output`.
:::

::

::barrel-tree
::

::field-group

:::field{name="'named'"}
Re-exports each symbol by name, for explicit imports and tree-shaking.
:::

:::field{name="'all'"}
Re-exports every file with `export *`.
:::

:::field{name="false"}
Writes no barrel for this plugin and leaves its files out of the root barrel.
:::

::

See [`@kubb/plugin-barrel` options](/extensions/kubb-labs/plugin-barrel/options) for `nested` and `namespace`, and [Barrel rules](/extensions/kubb-labs/plugin-barrel/guides/barrel-rules) for the fallback to the root `output.barrel`.

### output.banner {#output-banner}

::field-group

:::field{type="string | ((meta: BannerMeta) => string)"}
Text at the top of every file the plugin generates, such as a license header or `'use server'`. Default: the root [`output.defaultBanner`](/docs/6.x/reference/configuration#outputdefaultbanner).

- The plugin's barrels get it too. The root barrel and the runtime files in `.kubb/` do not.
- A function returns the banner of each file, or `''` for none.
:::

::

`BannerMeta` has these fields:

| Field                                                          | Value                                          |
| -------------------------------------------------------------- | ---------------------------------------------- |
| `title`, `description`, `version`, `baseURL`                   | The values from the spec. Not set on a barrel. |
| `license`, `contact`, `tags`, `extensions`, and other metadata | The same                                       |
| `filePath`                                                     | The full output path                           |
| `baseName`                                                     | The file name, such as `pet.ts`                |
| `isBarrel`                                                     | `true` for an `index.ts` barrel                |

```typescript
banner: (meta) => (meta.isBarrel ? '' : "'use server'")
```

## group {#group}

::field-group

:::field{type="{ type: 'tag' | 'path', name?: (context: { group: string }) => string }"}
Puts each operation's files in a `{output.path}/{groupName}/` subfolder, such as `src/gen/clients/pet/` for `group: { type: 'tag' }` on `@kubb/plugin-axios`. Schema files are not grouped. Default: no grouping.
:::

:::field{name="group.type" type="'tag' | 'path'" required}
What sets each operation's group.
:::

:::field{name="group.name" type="(context: { group: string }) => string"}
Turns the group value into the folder name, for both types. Default: the tag or the first path segment in camelCase, so `pet store` becomes `petStore`.

- For `'tag'`, `group` is the tag as the spec writes it. ``({ group }) => `${group}Api` `` writes `petApi/`.
- For `'path'`, `group` is the full URL path, such as `/pet/{petId}`. ``({ group }) => `${group.split('/')[1]}Api` `` writes `petApi/`.
- With the `sdk` option of a client plugin, the class file of each tag takes the folder name too, such as `petApi/petApi.ts`.
:::

::

### group.type {#group-type}

::field-group

:::field{name="'tag'"}
The operation's first tag, or `default` without tags. Without a `group.name`, the folder sits inside the folders of the tag's OpenAPI 3.2 `parent` tags, such as `animals/cats/`.
:::

:::field{name="'path'"}
The first URL path segment, such as `pet` for `/pet/{petId}`.
:::

::

::grouping-diagram
::

> [!IMPORTANT]
> `group` needs [directory output](#output-mode), or the build stops with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options).

## include {#include}

::field-group

:::field{type="Array<Filter>"}
Generates only the operations and schemas that match an entry, such as `include: [{ type: 'tag', pattern: 'pet' }]`. Default: everything, also for an empty list.
:::

::

### How filters match

Entries of `include`, [`exclude`](#exclude), and [`override`](#override) have a `type`, and usually a `pattern`. Every type except `schemaName` matches operations. `exclude` wins over `include`.

| `type`        | Tests `pattern` against                                                                      |
| ------------- | -------------------------------------------------------------------------------------------- |
| `tag`         | Each operation tag                                                                           |
| `operationId` | The `operationId`                                                                            |
| `path`        | The full URL path, such as `/pet/{petId}`                                                    |
| `method`      | The HTTP method, ignoring case                                                               |
| `contentType` | Each request body content type                                                               |
| `schemaName`  | The `#/components/schemas` name                                                              |
| `extension`   | No pattern. Matches an `x-*` `key` on the operation, and `value` by strict equality when set |

> [!WARNING]
> A string `pattern` is a regular expression, so `'pet'` also matches `'petType'`. Write `'^pet$'` for an exact match. An invalid one, such as `'('`, fails the run with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options).

::collapsible{name="the Filter type"}

```typescript [Type definition]
export type Filter =
  | { type: 'tag' | 'operationId' | 'path' | 'contentType' | 'schemaName'; pattern: string | RegExp }
  | { type: 'method'; pattern: HttpMethod | RegExp }
  | { type: 'extension'; key: `x-${string}`; value?: unknown }
```

::

### Which schemas a filter keeps {#filters}

Only `schemaName` entries filter schemas by name. They also affect the schemas that the matched ones reference, directly or indirectly:

| Entries                                  | Schemas                                                                                                   |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `include` with only operation entries    | Keeps the schemas those operations use                                                                    |
| `include` with only `schemaName` entries | Keeps the matched schemas and what they reference. Generates no operations                                |
| `include` with both kinds of entries     | Keeps the matched schemas and what they reference, not what the operations use                            |
| `exclude` with a `schemaName` entry      | Drops the matched schemas, and the ones that only they reference                                          |
| `override` with a `schemaName` entry     | Applies to the matched schemas and what they reference, unless those match an `override` entry themselves |

> [!WARNING]
> A generated file still imports a schema that you filter out, and that import does not resolve:
>
> - In an `include` with both kinds of entries, add an entry for each schema the operations use.
> - When you exclude a schema, also exclude what uses it.

## exclude {#exclude}

::field-group

:::field{type="Array<Filter>"}
Skips every operation or schema that matches an [entry](#how-filters-match), such as `{ type: 'extension', key: 'x-internal', value: true }`. Default: `[]`.
:::

::

## override {#override}

::field-group

:::field{type="Array<Override>"}
Gives matching operations or schemas other plugin options. Entries match as in [How filters match](#how-filters-match), and only the first match applies. Default: `[]`.
:::

::

> [!WARNING]
> `options` merges shallowly over the plugin options, so an object option such as `enum` replaces the plugin's value whole. Give it every field.

```typescript [kubb.config.ts]
import { pluginAxios } from '@kubb/plugin-axios'

pluginAxios({
  override: [{ type: 'tag', pattern: 'admin', options: { output: { path: 'admin' } } }],
})
```

`Override` is `Filter & { options }`:

- `options` takes the plugin options that can differ per operation or schema, such as `output` and `group`.
- `include`, `exclude`, `resolver`, and `macros` apply to the whole plugin, so they do nothing in `options`.
- An `output` without `mode` gets its mode from `output.path`.

## resolver {#resolver}

::field-group

:::field{type="ResolverInput<Resolver>"}
Changes how the plugin names generated files and symbols. Default: the plugin's resolver.

- Pass a patch or a full resolver. Omitted members keep the plugin's behavior.
- To combine several, use [`Resolver.merge`](/docs/6.x/reference/kit/resolvers#resolver-merge), such as `Resolver.merge(resolverTs, patchA, patchB)`.
- In a method, `this` is the full resolver, so `this.default.name(name)` reuses the built-in casing.
:::

::

See [Resolvers](/docs/6.x/how-to/customize#resolvers) for examples, and [Resolver overrides](/docs/6.x/reference/kit/resolvers#resolver-overrides) for the members every resolver has. A plugin's options page lists its own, such as `param` on `@kubb/plugin-ts`.

## macros {#macros}

::field-group

:::field{type="Array<Macro>"}
Rewrite AST nodes before the plugin prints them, without forking its templates. Default: `[]`.
:::

::

- Macros run in order, each on the previous output, after the [adapter's `macros`](/extensions/kubb-labs/adapter-oas/options#macros).
- A macro with `enforce: 'pre'` runs before the others, and one with `enforce: 'post'` after them.
- `@kubb/plugin-fetch`, `@kubb/plugin-axios`, `@kubb/plugin-ky`, and `@kubb/plugin-client` run their built-in macros first.
- Filters match the rewritten node, so `include` can keep operations a macro tagged.

See [Macros](/docs/6.x/how-to/customize#macros) for a walkthrough, and [`ast.macro`](/docs/6.x/reference/kit/ast#macros) for callbacks and built-in macros.
