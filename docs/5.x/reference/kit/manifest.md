---
layout: doc
title: kubb-extension.json - Extension manifest reference
description: 'Reference for kubb-extension.json, the manifest a Kubb plugin, adapter, or parser ships on npm: its fields, Studio option entries, and validation.'
outline:
  - 2
  - 3
order: 14
navigation:
  title: Manifest
  icon: i-iconoir-page
---

# Extension manifest

`kubb-extension.json`, at the package root, describes an extension to the [registry](/extensions), [`kubb add`](/docs/5.x/reference/commands/add), [`init`](/docs/5.x/reference/commands/init), [`list`](/docs/5.x/reference/commands/list), [`search`](/docs/5.x/reference/commands/search), and the [Studio](/docs/5.x/reference/commands/studio#plugins-in-studio) runner. Generation reads the extension's [`meta`](/docs/5.x/reference/kit/extensions#meta) instead. [Publish a plugin](/docs/5.x/how-to/publish-a-plugin) walks through adding one.

```json [kubb-extension.json]
{
  "$schema": "https://kubb.dev/schemas/kubb-extension.json",
  "kind": "plugin",
  "name": "plugin-example",
  "export": "pluginExample",
  "displayName": "Example",
  "description": "Writes a comment with the HTTP method and path of every operation.",
  "maintainers": [{ "name": "Acme", "github": "acme" }],
  "compatibility": { "kubb": ">=5.8.3", "node": ">=22" }
}
```

## Fields

Readers ignore unknown top-level keys, and every URL must use HTTPS.

::field-group

### `$schema`

:::field{type="string"}
[`https://kubb.dev/schemas/kubb-extension.json`](https://kubb.dev/schemas/kubb-extension.json), for editor validation and completion.
:::

### `kind`

:::field{type="'plugin' | 'adapter' | 'parser'" required}
`kubb add` adds a `plugin` or `parser` to the config, and prints the code for an `adapter`.
:::

### `name`

:::field{type="string" required}
The extension's `meta.name`, such as `plugin-zod` or `oas`, shaped like an npm package name: at most 214 characters, an optional `@scope/`, and lowercase letters, digits, `.`, `_`, `~`, and `-`, starting with a letter, digit, or `~`.
:::

### `export`

:::field{type="string" required}
The factory identifier users call in `kubb.config.ts`, such as `pluginZod`. `kubb add` imports it, and the Studio runner calls it.
:::

### `displayName`

:::field{type="string" required}
Human-readable, such as `Zod`.
:::

### `description`

:::field{type="string" required}
One sentence on what the extension does.
:::

### `category`

:::field{type="string"}
A filter category, such as `validation`. The registry replaces it with the reviewer's pick.
:::

### `icon`

:::field{type="{ light: string; dark?: string }"}
Icons for light and dark backgrounds. Without one, Studio shows a generic icon.
:::

### `media`

:::field{type="Array<string>"}
Screenshots or videos.
:::

### `tags`

:::field{type="Array<string>"}
Search keywords.
:::

### `docs`

:::field{type="string"}
The documentation URL.
:::

### `maintainers`

:::field{type="Array<{ name: string; github?: string }>"}
Shown on the kubb.dev page.
:::

### `dependencies`

:::field{type="Array<string>"}
Extensions that must be in the same config, such as `["plugin-ts"]`, checked by `kubb init` and listed on kubb.dev. At runtime, Kubb checks the plugin's own [`dependencies`](/docs/5.x/reference/kit/extensions#dependencies).
:::

### `optionalDependencies`

:::field{type="Array<string>"}
The runtime `dependencies` marked `optional: true` or picked from options, such as `["plugin-faker"]` for `@kubb/plugin-msw` with `parser: 'faker'`. `kubb init` does not require them.
:::

### `provides`

:::field{type="Array<{ name: string; when?: Record<string, JSONValue> }>"}
Capabilities for other extensions, such as `types` from `@kubb/plugin-ts` for client and query plugins. Names use lowercase letters, digits, and single hyphens, start with a letter, and have at most 64 characters.

`when` lists option values, by `key`, that must all hold, an unset option counting as its `default`. It cannot be empty, and each key must be an `options` entry, or Kubb skips the extension. Same-`name` entries are alternatives.

```json
"provides": [{ "name": "types", "when": { "inferred": true } }]
```

:::

### `requires`

:::field{type="Array<string>"}
Capabilities the extension needs from any other extension, such as `["types"]`. Use it over `dependencies` when more than one extension can fill the need. Each name follows the same format as in `provides`. `kubb init` reports a capability that no chosen plugin provides by default, `kubb add` offers a plugin that does, `kubb remove` keeps the only plugin that can, and Studio warns when no enabled extension does.
:::

### `runtimeDependencies`

:::field{type="Record<string, string>"}
npm packages the generated code imports, with the semver range each supports, such as `{ "zod": "^4.0.0" }`. [`kubb add`](/docs/5.x/reference/commands/add#add-runtime-dependencies), [`init`](/docs/5.x/reference/commands/init), and [`update`](/docs/5.x/reference/commands/update) install the missing ones. A tag such as `latest`, a URL, or a `file:`, `npm:`, `workspace:`, or `github:` spec makes the manifest invalid. Leave out test tooling, such as `msw` or `cypress`, since Kubb installs these into `dependencies`.
:::

### `compatibility`

:::field{type="{ kubb?: string; node?: string }"}
Semver ranges for `@kubb/core` and Node.js. Any other key, such as a typo like `nodejs`, makes the manifest invalid. `kubb add` and `kubb update` check them before installing, and Kubb checks them at runtime through `meta.compatibility`, so [import them from the manifest](#import-compatibility-into-meta).
:::

### `role`

:::field{type="'client' | 'consumer'"}
Plugins only. `client` ships the HTTP client runtime, like `@kubb/plugin-fetch`. `consumer` calls a client but ships none, like `@kubb/plugin-react-query`. `kubb init` and Studio require a client next to a consumer.
:::

### `beta`

:::field{type="boolean"}
`true` while options and output can change in a minor release, shown as a Beta badge on kubb.dev and in Studio.
:::

### `options`

:::field{type="Array<ExtensionManifestOption>"}
The [form fields](#option-entries) Studio shows. Studio builds a form for every kind and lets users toggle plugins.
:::

### `blueprint`

:::field{type="ExtensionBlueprint"}
How the extension is built from [hand-written fixtures](#blueprint). A coding agent reads it, and the extension's own tests read it. Kubb ignores it, so a malformed `blueprint` never makes Kubb skip the extension.
:::

::

## Option entries {#option-entries}

Each entry is a Studio form field editing the value at `path` in the factory's options.

| Field         | Type                                                    | Required          | Description                                                                                            |
| ------------- | ------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------ |
| `key`         | `string`                                                | Yes               | Stable, unique key, such as `enumType`.                                                                |
| `path`        | `Array<string>`                                         | Yes               | Where the value lives, such as `["enum", "type"]`, without `__proto__`, `constructor`, or `prototype`. |
| `label`       | `string`                                                | Yes               | The field label.                                                                                       |
| `type`        | `'select' \| 'boolean' \| 'text' \| 'number' \| 'list'` | Yes               | The field type.                                                                                        |
| `description` | `string`                                                | No                | Help text below the field.                                                                             |
| `default`     | any JSON value                                          | No                | Runtime default, shown when unset. Studio never writes a value equal to it.                            |
| `choices`     | `Array<{ label?: string; value: JSONValue }>`           | For `select`      | At least one. `null` leaves the option unset. A `default` must equal one.                              |
| `trueValue`   | any JSON value                                          | No, for `boolean` | Written for `true`. Defaults to `true`.                                                                |
| `falseValue`  | any JSON value                                          | No, for `boolean` | Written for `false`. Defaults to `false`.                                                              |
| `item`        | any JSON value                                          | No, for `list`    | A template per entry, where each `"$item"` string becomes the entry. Without it, entries are strings.  |
| `itemCase`    | `'upper'`                                               | No, for `list`    | Uppercases each entry.                                                                                 |

## Blueprint {#blueprint}

A `blueprint` records what an extension is built and tested from: an input, the plugin config, and hand-written files the extension must generate. Kubb Studio's `kubb-extension` skill guides a coding agent from it, and a Vitest test in the package compares every generated file with its fixture. Keep these files in the repository: they do not ship with the package.

```json [kubb-extension.json]
{
  "blueprint": {
    "why": "No official plugin generates zustand stores.",
    "input": "fixtures/input/petStore.yaml",
    "reference": "plugin-swr",
    "plugins": [{ "name": "plugin-fetch", "options": { "output": { "path": "./clients" }, "group": { "type": "tag" } } }],
    "holdout": "updatePet",
    "fixtures": [{ "expected": "fixtures/expected/stores/pet/useGetPetByIdStore.ts", "operationId": "getPetById", "covers": "GET with a path param" }],
    "rules": ["`run` never throws. It stores the error and returns `undefined`."]
  }
}
```

| Key         | Type                                        | Required | Description                                                                                         |
| ----------- | ------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------- |
| `why`       | `string`                                    | No       | Why no existing extension or option is enough.                                                      |
| `input`     | `string`                                    | No       | The input the fixtures were written for.                                                            |
| `reference` | `string \| Array<string>`                   | No       | The `meta.name` of the official extension to read first.                                            |
| `plugins`   | `Array<{ name: string; options?: object }>` | No       | The plugins the fixtures were generated with, in config order.                                      |
| `holdout`   | `string`                                    | No       | An `operationId` or schema name with no fixture, so a test can check the extension reads the input. |
| `fixtures`  | `Array<ExtensionBlueprintFixture>`          | No       | Each has `expected`, `covers`, and one of `operationId`, `schemaName`, or `input`.                  |
| `cases`     | `Array<ExtensionBlueprintCase>`             | No       | Configs whose whole output is compared with a folder of expected files.                             |
| `rules`     | `Array<string>`                             | No       | What the fixtures cannot show, such as naming, and what happens on an error.                        |

A blueprint has `fixtures`, `cases`, or both. Paths are relative to the package root and use forward slashes. Only an `input` may contain `..`, so a monorepo can share its specs. `expected` lies under `fixtures/expected/`, laid out like the generated folder. A plugin fixture names an `operationId` or a `schemaName`. An adapter or parser fixture names its `input` file, and its `expected` can be a folder.

A case is one whole build. It has a `name`, an `input`, the `plugins`, and an `expected` folder, plus `adapter` (defaults to `adapter-oas`) and the config's `output` options other than `path`. The case must generate exactly the files in `expected`, within the top-level folders it holds, so a missing or extra file fails as well as a changed one:

```json [kubb-extension.json]
{
  "blueprint": {
    "cases": [
      {
        "name": "queryDisabled",
        "input": "../../schemas/3.0.x/petStore.yaml",
        "adapter": { "name": "adapter-oas", "options": { "validate": false } },
        "output": { "barrel": false },
        "plugins": [{ "name": "plugin-ts" }, { "name": "plugin-swr", "options": { "query": false } }],
        "expected": "fixtures/expected/queryDisabled"
      }
    ]
  }
}
```

## Import `compatibility` into `meta` {#import-compatibility-into-meta}

Import only `compatibility` into `meta`, so the ranges live in one file and a bundler drops the rest. Keep `name` a typed constant, since a JSON import widens it to `string`.

```typescript [src/plugin.ts]
import { defineExtension } from 'kubb/kit'
import { compatibility } from '../kubb-extension.json'
import { version } from '../package.json'

export const pluginExampleName = 'plugin-example'

export const pluginExample = defineExtension({
  kind: 'plugin',
  meta: { name: pluginExampleName, version, compatibility },
  // ...
})
```

> [!WARNING]
> Named JSON imports need a bundler that inlines them, such as tsdown. With plain `tsc` and `"module": "NodeNext"`, write the ranges in `meta.compatibility` instead.

## Manifest validation {#manifest-validation}

Kubb skips an invalid manifest. In code, `isExtensionManifest(value)` from `kubb/kit` runs Kubb's checks, and `manifestProblems(manifest)` lists a well-formed manifest's option problems, invalid `runtimeDependencies` ranges, and `when` keys that are not options.

| Reader                                                                | Checks                                                                                                                                                                                                                                                                                                                          | On failure                                                                             |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `kubb add`, `init`, `update`, `list`, `search`, and the Studio runner | The required fields and their shape, each `maintainers` and `options` entry, extension names in `dependencies` and `optionalDependencies`, each `provides` and `requires` entry, the package names and ranges in `runtimeDependencies`, `role`, `beta`, `compatibility`, unique option keys, and `select` choices and defaults. | The manifest is skipped.                                                               |
| The registry                                                          | The JSON Schema, unique option keys, `choices` on every `select`, a `select` default that equals one of its choices, a semver range for each `runtimeDependencies` value, and an option for every `when` key in `provides`.                                                                                                     | The review pull request lists the problem, and the weekly bump keeps the previous pin. |
