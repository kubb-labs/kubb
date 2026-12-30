---
layout: doc
title: kubb-extension.json - Extension manifest reference
description: 'Reference for kubb-extension.json, the manifest a Kubb plugin or adapter ships on npm: its fields, Studio option entries, and validation.'
outline:
  - 2
  - 3
order: 14
navigation:
  title: Manifest
  icon: i-iconoir-page
---

# Extension manifest

`kubb-extension.json`, at the package root, describes an extension to:

- The [registry](/extensions).
- [`kubb add`](/docs/6.x/reference/commands/add), [`init`](/docs/6.x/reference/commands/init), and [`update`](/docs/6.x/reference/commands/update).
- The [Studio](/docs/6.x/reference/commands/studio#plugins-in-studio) runner.

Generation reads the extension's [`meta`](/docs/6.x/reference/kit/extensions#meta) instead.

> [!TIP]
> To add a manifest to your package, follow [Publish a plugin](/docs/6.x/how-to/publish-a-plugin).

```json [kubb-extension.json]
{
  "$schema": "https://kubb.dev/schemas/kubb-extension.json",
  "kind": "plugin",
  "name": "plugin-example",
  "export": "pluginExample",
  "displayName": "Example",
  "description": "Writes a comment with the HTTP method and path of every operation.",
  "maintainers": [{ "name": "Acme", "github": "acme" }],
  "compatibility": { "kubb": ">=6.0.0", "node": ">=24.11" }
}
```

## Fields

| Field         | Type                                       | Description                                                                                    |
| ------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `$schema`     | `string`                                   | [The JSON Schema](https://kubb.dev/schemas/kubb-extension.json), for validation in your editor |
| `kind`        | `'plugin' \| 'adapter'`                    | `kubb add` adds a plugin to the config, and prints the code for an adapter                     |
| `name`        | `string`                                   | The extension's `meta.name`, such as `plugin-zod` or `oas`                                     |
| `export`      | `string`                                   | The factory users call in `kubb.config.ts`, such as `pluginZod`                                |
| `displayName` | `string`                                   | The name people see, such as `Zod`                                                             |
| `description` | `string`                                   | One sentence on what the extension does                                                        |
| `category`    | `string`                                   | Filter category, such as `validation`. The registry uses the reviewer's pick                   |
| `icon`        | `{ light: string; dark?: string }`         | Icons for light and dark backgrounds. Without one, Studio shows a generic icon                 |
| `media`       | `Array<string>`                            | Screenshots or videos                                                                          |
| `tags`        | `Array<string>`                            | Search keywords                                                                                |
| `docs`        | `string`                                   | The documentation URL                                                                          |
| `maintainers` | `Array<{ name: string; github?: string }>` | Shown on the kubb.dev page                                                                     |
| `beta`        | `boolean`                                  | `true` while options and output can change in a minor release. Shows a Beta badge              |
| `options`     | `Array<ExtensionManifestOption>`           | The [form fields](#option-entries) Studio shows, for a plugin or an adapter                    |

- `kind`, `name`, `export`, `displayName`, and `description` are required.
- `name` has at most 214 characters, like an npm package name: an optional `@scope/`, then lowercase letters, digits, `.`, `_`, `~`, and `-`. It starts with a letter, digit, or `~`.
- Every URL must use HTTPS.
- Kubb and Studio ignore an unknown key at the top level, in an option, and in a choice. The registry accepts one only at the top level.

These fields say what the extension needs and what it gives to others. All of them are optional.

::field-group

### `dependencies`

:::field{type="Array<string>"}
Extensions that must be in the same config, such as `["plugin-ts"]`.

- `kubb init` reports a missing one. `kubb add` and Studio warn about it.
- At runtime, Kubb checks the plugin's own [`dependencies`](/docs/6.x/reference/kit/extensions#dependencies) instead.

:::

### `optionalDependencies`

:::field{type="Array<string>"}
The runtime `dependencies` that are `optional: true` or depend on an option, such as `["plugin-faker"]` for `parser: 'faker'` in `@kubb/plugin-msw`. `kubb init` does not require them.
:::

### `provides`

:::field{type="Array<{ name: string; when?: Record<string, JSONValue> }>"}
Capabilities for other extensions, such as `types` from `@kubb/plugin-ts` for client and query plugins.

```json
"provides": [{ "name": "types", "when": { "inferred": true } }]
```

- `name`: at most 64 lowercase letters, digits, and single hyphens, with a letter first.
- `when`: option values, by `key`, that must all hold. An unset option counts as its `default`.
- `when` cannot be empty, and each key must be an `options` entry.
- Entries with the same `name` are alternatives.

:::

### `requires`

:::field{type="Array<string>"}
Capabilities the extension needs, such as `["types"]`, named as in `provides`. Use it over `dependencies` when more than one extension can fill the need.

- `kubb init` reports one that no chosen plugin provides by default.
- `kubb add` warns when no plugin in the config provides it.
- Studio warns when no enabled extension does.

:::

### `runtimeDependencies`

:::field{type="Record<string, string>"}
npm packages the generated code imports, each with its supported semver range, such as `{ "zod": "^4.0.0" }`.

- [`kubb add`](/docs/6.x/reference/commands/add#add-runtime-dependencies), `init`, and `update` install the missing ones into `dependencies`.
- Leave out test tooling, such as `msw` or `cypress`.
- Only a range is valid, not a tag such as `latest`, a URL, or a `file:`, `npm:`, `workspace:`, or `github:` spec.

:::

### `compatibility`

:::field{type="{ kubb?: string; node?: string }"}
Semver ranges for `@kubb/core` and Node.js. Any other key, such as `nodejs`, makes the manifest invalid.

- `kubb add`, `init`, and `update` check the ranges before they install.
- At runtime, Kubb checks `meta.compatibility` instead, so [import the ranges from the manifest](#import-compatibility-into-meta).

:::

### `role`

:::field{type="'client' | 'consumer'"}
Plugins only. `kubb init` and Studio require a client next to a consumer.

- `client` ships the HTTP client runtime, like `@kubb/plugin-fetch`.
- `consumer` calls a client but ships none, like `@kubb/plugin-react-query`.

:::

::

## Option entries {#option-entries}

Each entry is a Studio form field. It edits the value at `path` in the factory's options.

| Field         | Type                                                    | Description                                       |
| ------------- | ------------------------------------------------------- | ------------------------------------------------- |
| `key`         | `string`                                                | Stable, unique key, such as `enumType`            |
| `path`        | `Array<string>`                                         | Where the value lives, such as `["enum", "type"]` |
| `label`       | `string`                                                | The field label                                   |
| `type`        | `'select' \| 'boolean' \| 'text' \| 'number' \| 'list'` | The field type                                    |
| `description` | `string`                                                | Help text below the field                         |
| `default`     | any JSON value                                          | Runtime default, shown when the option is unset   |

- `key`, `path`, `label`, and `type` are required.
- `path` cannot contain `__proto__`, `constructor`, or `prototype`.
- Studio leaves out a plugin value that equals its `default`, except in `output`.

Some fields work with one `type` only:

| `type`    | Field        | Type                                          | Description                                                   |
| --------- | ------------ | --------------------------------------------- | ------------------------------------------------------------- |
| `select`  | `choices`    | `Array<{ label?: string; value: JSONValue }>` | Required, at least one. `null` leaves the option unset        |
| `boolean` | `trueValue`  | any JSON value                                | Written for `true`. Defaults to `true`                        |
| `boolean` | `falseValue` | any JSON value                                | Written for `false`. Defaults to `false`                      |
| `list`    | `item`       | any JSON value                                | Template per entry, with the entry in place of each `"$item"` |
| `list`    | `itemCase`   | `'upper'`                                     | Uppercases each entry                                         |

- The `default` of a `select` must equal one of its `choices`.
- Without `item`, the entries of a `list` are strings.

## Import `compatibility` into `meta` {#import-compatibility-into-meta}

Import `compatibility`, so the ranges live in one file:

- Import only that key, so a bundler drops the rest.
- Keep `name` a typed constant, since a JSON import widens it to `string`.

```typescript [src/plugin.ts]
import { defineExtension } from 'kubb/kit'
import { compatibility } from '../kubb-extension.json'
import { version } from '../package.json'

export const pluginExampleName = 'plugin-example'

export const pluginExample = defineExtension({
  kind: 'plugin',
  meta: { name: pluginExampleName, version, compatibility, issues: 'https://github.com/acme/kubb-plugins/issues' },
  // ...
})
```

> [!WARNING]
> Named JSON imports need a bundler that inlines them, such as tsdown. With plain `tsc` and `"module": "NodeNext"`, write the ranges in `meta.compatibility` instead.

## Manifest validation {#manifest-validation}

Kubb and the registry check the JSON Schema, and the rules above for `options`, `runtimeDependencies`, and `provides`. Kubb also checks the format of `name`.

| Reader                                              | On failure                                                                           |
| --------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `kubb add`, `init`, `update`, and the Studio runner | Skips the manifest                                                                   |
| The registry                                        | Lists the problem in the review pull request. The weekly bump keeps the previous pin |

To check a manifest in code, use `kubb/kit`:

| Function                     | Does                                                                 |
| ---------------------------- | -------------------------------------------------------------------- |
| `isExtensionManifest(value)` | Runs all of Kubb's checks                                            |
| `manifestProblems(manifest)` | Lists the problems with those three fields in a well-formed manifest |
