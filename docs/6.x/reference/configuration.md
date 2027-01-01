---
layout: doc
title: kubb.config.ts - Configuration reference
description: Reference for kubb.config.ts in Kubb v6. How Kubb finds and loads the config, the defaults, and every top-level and output option.
outline:
  - 2
  - 3
order: 1
navigation:
  title: Configuration
  icon: i-iconoir-settings
---

# Configuration

`kubb.config.ts` tells Kubb which spec to read, where to write, and which plugins to run. Its default export is a `defineConfig` call:

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'

export default defineConfig({
  name: 'petStore',
  input: './petStore.yaml',
  output: { path: './src/gen' },
  plugins: [pluginTs()],
})
```

## How Kubb loads a config {#how-kubb-loads-a-config}

Kubb loads the `--config` file. Without that flag, it loads the first match in the working folder or a parent.

### Search order {#config-loading}

- In each folder, `.kubbrc.*` comes before `kubb.config.*`, and the folder before its `.config/` and `configs/` subfolders.
- The extension order is `.ts`, `.mts`, `.cts`, `.js`, `.mjs`, `.cjs`.
- When nothing matches, the CLI stops and suggests `kubb init`.
- The extension commands, such as `kubb add`, [search the same way](/docs/6.x/reference/commands#project-files).

### What a config file can use {#config-module}

Kubb loads the config with [jiti](https://github.com/unjs/jiti), which compiles TypeScript as it loads:

- **ES modules and CommonJS.** Write `import` and `export`, or `require` and `module.exports`, in a project with or without `"type": "module"`. A TypeScript config that uses `import` can also read `__dirname`, `__filename`, and `require`.
- **Imports without an extension.** `./helper` finds `helper.ts`, `./helper.js` finds `helper.ts`, and a folder finds its `index` file.
- **All TypeScript syntax.** Enums, a `namespace` that holds code, and a constructor parameter property such as `constructor(private name: string)`.
- **JSX.** A `.tsx` or `.jsx` file that the config imports compiles to `@kubb/renderer-jsx`.

Every load reads the config and the TypeScript files it imports again, so `--watch` picks up an edit. A plain JavaScript file that the config imports stays cached until Kubb restarts.

> [!NOTE]
> An alias from the `paths` of `tsconfig.json` is not resolved. Use a relative path, or the [`imports`](https://nodejs.org/api/packages.html#imports) field of `package.json`.

## Config formats

`defineConfig` takes an object, a Promise of one, an array, or a function that returns any of these. It adds the default `adapter` to each config. Kubb fills in the other [defaults](#defaults) when it runs.

### Config function

A function can read how Kubb runs, such as watch mode:

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'

export default defineConfig(({ watch }) => ({
  input: './petStore.yaml',
  output: { path: './src/gen', clean: !watch },
}))
```

| Field      | Type                                           | Value                                                                                                               |
| ---------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `input`    | `string \| undefined`                          | The [`<input>`](/docs/6.x/reference/commands/generate#arguments) argument, which overrides [`config.input`](#input) |
| `watch`    | `boolean \| undefined`                         | `true` in [watch mode](/docs/6.x/reference/commands/generate#watch-mode)                                            |
| `logLevel` | `'silent' \| 'info' \| 'verbose' \| undefined` | The [`--log-level`](/docs/6.x/reference/commands/generate#options)                                                  |
| `config`   | `string \| undefined`                          | The [`--config`](/docs/6.x/reference/commands/generate#options) path                                                |

A [build tool integration](/docs/6.x/integrations/build-tools) sets none of these fields, so `watch` is `undefined` in a dev server.

### Multiple configurations (array)

An array generates from several specs in one run. [`shared`](#shared) generates their common schemas once.

```typescript twoslash [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'

const shared = { path: './src/gen/common' }

export default defineConfig([
  { input: './animals.json', output: { path: './src/gen/animals' }, shared, plugins: [pluginTs()] },
  { input: './fruits.json', output: { path: './src/gen/fruits' }, shared, plugins: [pluginTs()] },
])
```

Kubb stops with [`KUBB_INVALID_CONFIG`](/docs/6.x/reference/diagnostics#kubb-invalid-config) when the array is empty.

## Defaults {#defaults}

- `kubb generate`, `createKubb` from `kubb`, and the [build tool integrations](/docs/6.x/integrations/build-tools) apply every default.
- `defineConfig` from `kubb/config` adds only the `adapter`. Kubb fills in the rest when it runs.
- `createKubb` from `@kubb/core` applies only the rows marked Core. Without a config file, its `root` is `process.cwd()`.

| Option                          | Default                                                                | Core |
| ------------------------------- | ---------------------------------------------------------------------- | ---- |
| `input`, `output.path`          | None. Required, `input` only with an adapter                           |      |
| `output.clean`, `output.barrel` | `false`                                                                | Yes  |
| `output.write`                  | `true`                                                                 | Yes  |
| `output.format`, `output.lint`  | `false`                                                                | Yes  |
| `output.defaultBanner`          | `'simple'`                                                             | Yes  |
| `output.extension`              | `{ '.ts': '' }`                                                        | Yes  |
| `plugins`                       | `[]`                                                                   | Yes  |
| `adapter`                       | `adapterOas()`                                                         |      |
| `root`                          | The config file's folder, or the folder above `.config/` or `configs/` | Yes  |

## Top-level options

::field-group

### `name`

:::field{type="string"}
The name before the input in the run heading, such as `petStore ./petStore.yaml`. CI and piped output show a `config: petStore` line instead. Default: none, shown as `kubb`.
:::

### `input`

:::field{type="string | Record<string, unknown>"}
The spec to read. Required when an adapter is set, which `defineConfig` does by default. Default: none. Kubb detects the kind:

| Value                                                                         | Read as                                  |
| ----------------------------------------------------------------------------- | ---------------------------------------- |
| An object                                                                     | A parsed spec                            |
| A string starting with `{` or `[`, spanning lines, or opening with a YAML key | Inline JSON or YAML                      |
| A string starting with `git+`                                                 | A file in a git repository               |
| A URL string                                                                  | A remote spec                            |
| Any other string                                                              | A file path, relative to [`root`](#root) |

A git input has the form `git+<repo>#<ref>:<path>`:

- `<ref>` is a branch, a tag, or a full commit SHA. Leave out `<ref>:` to use the default branch.
- A SHA works only on hosts that fetch by SHA, such as GitHub and GitLab.
- Kubb runs a shallow `git fetch` into a temporary folder, so it needs `git` on the `PATH`.
- A private repository uses your local git credentials.

See [Read the spec from a git repository](/docs/6.x/how-to/recipes#read-the-spec-from-a-git-repository), and [External `$ref` files](#external-refs).
:::

### `output`

Where and how Kubb writes files. `output.mode`, `output.banner`, and `output.footer` exist only as [plugin options](/docs/6.x/reference/plugin-options#output).

#### `output.path`

:::field{type="string" required}
The folder for generated files, absolute or relative to `root`. Plugin output paths resolve inside it.
:::

#### `output.clean`

:::field{type="boolean"}
Empties `output.path`, and the [`shared`](#shared) directory when set, right before Kubb writes the new files. A run that cannot read the spec keeps the old files. Default: `false`.

> [!CAUTION]
> Use `clean: true` only on a folder of generated code. Kubb stops with [`KUBB_CLEAN_ROOT`](/docs/6.x/reference/diagnostics#kubb-clean-root) when `output.path` or `shared.path` is the project root or a parent of it, also with `output.write: false`.
:::

#### `output.write`

:::field{type="boolean"}
Writes the generated files to disk. Default: `true`.

With `false`:

- Kubb writes nothing to the project, and skips `output.clean`.
- It skips `output.format`, `output.lint`, and `output.postGenerate`, and reports [`KUBB_OUTPUT_PASSES_SKIPPED`](/docs/6.x/reference/diagnostics#kubb-output-passes-skipped) when one is set.
- It still fetches a git input into a temporary folder.
- Each file in the result of [`createKubb`](/docs/6.x/reference/kit/engine#generateresult-fields) holds its printed source as `text`, such as for a test.

```typescript
import { createKubb } from 'kubb'
import { pluginTs } from '@kubb/plugin-ts'

const { files } = await createKubb({ input: './petStore.yaml', output: { path: './gen', write: false }, plugins: [pluginTs()] }).generate()

console.log(files[0]?.text)
```
:::

#### `output.format`

:::field{type="'auto' | 'prettier' | 'biome' | 'oxfmt' | 'bun' | false"}
The formatter for the generated files. Default: `false`.
:::

:::field{name="'auto'"}
Runs the first installed of oxfmt, Biome, and Prettier.
:::

:::field{name="'oxfmt', 'biome', 'prettier'"}
Runs that tool with its own config.
:::

:::field{name="'bun'"}
Runs [`bun fmt`](https://bun.com/docs/format). Needs Bun 1.4.4 or later. `'auto'` never picks it.
:::

#### `output.lint`

:::field{type="'auto' | 'eslint' | 'biome' | 'oxlint' | 'bun' | false"}
The linter for the generated files. Default: `false`.
:::

:::field{name="'auto'"}
Runs the first installed of oxlint, Biome, and ESLint.
:::

:::field{name="'oxlint', 'biome', 'eslint'"}
Runs that tool.
:::

:::field{name="'bun'"}
Runs [`bun lint --fix`](https://bun.com/docs/lint). Needs Bun 1.5 or later. `'auto'` never picks it.
:::

#### `output.postGenerate`

:::field{type="Array<string | { name?: string; command: string }>"}
Commands to run in order from `root`, after the formatter and the linter. `{ name, command }` labels a step in the CLI output. Default: none.

```typescript
postGenerate: [{ name: 'types', command: 'npm run typecheck' }, 'biome check --write ./src/gen']
```

- Kubb runs each command without a shell, so `&&`, pipes, `VAR=1 cmd`, and globs are plain text. To chain steps, use `npm run <script>`.
- Quotes group an argument, as in `--config="my config.json"`.
- Format, lint, and `postGenerate` run only after a build without errors.
- A failing step reports [`KUBB_FORMAT_FAILED`](/docs/6.x/reference/diagnostics#kubb-format-failed), [`KUBB_LINT_FAILED`](/docs/6.x/reference/diagnostics#kubb-lint-failed), or [`KUBB_POST_GENERATE_FAILED`](/docs/6.x/reference/diagnostics#kubb-post-generate-failed).
:::

#### `output.barrel`

:::field{type="{ type: 'all' | 'named' } | false"}
The root `index.ts` at `output.path`, with the values of the plugin-level [`output.barrel`](/docs/6.x/reference/plugin-options#output-barrel). A plugin without its own `output.barrel` inherits it. Default: `false`, no root `index.ts`. See [Barrel files](/docs/6.x/reference/barrels) and [Add barrel files](/docs/6.x/how-to/recipes#barrel-files).
:::

#### `output.defaultBanner`

:::field{type="'simple' | 'full' | false"}
The notice at the top of each generated file, except barrels and the runtime files in `.kubb/`. A plugin's [`output.banner`](/docs/6.x/reference/plugin-options#output-banner) replaces it. Default: `'simple'`.
:::

:::field{name="'simple'"}
A comment with `Generated by Kubb (https://kubb.dev/).` and `Do not edit manually.`
:::

:::field{name="'full'"}
Adds the `Source`, `Title`, and `Version` lines, such as `Source: petStore.yaml`.
:::

:::field{name="false"}
Writes no banner.
:::

#### `output.extension`

:::field{type="Record<string, string>"}
The extension on relative `import` and `export` specifiers. Each key is the extension of a generated file, and its value is the extension its relative specifiers get. `''` drops it. Default: `{ '.ts': '' }`.

| Value              | Writes                           | Use it when                                                                         |
| ------------------ | -------------------------------- | ----------------------------------------------------------------------------------- |
| `{ '.ts': '' }`    | `import { api } from './api'`    | A bundler or `moduleResolution: 'bundler'` resolves the files                       |
| `{ '.ts': '.js' }` | `import { api } from './api.js'` | You compile the output to ESM JavaScript                                            |
| `{ '.ts': '.ts' }` | `import { api } from './api.ts'` | Node.js runs the `.ts` files, or you compile with `rewriteRelativeImportExtensions` |

- For `.tsx` files, add a `.tsx` key, such as `{ '.ts': '.js', '.tsx': '.js' }`. A file whose extension has no key writes specifiers without an extension.
- Package specifiers, relative specifiers without an extension, and file names on disk never change.
- The map also applies to templates a plugin copies into the output, such as the `.kubb/` files of [`@kubb/plugin-fetch`](/extensions/kubb-labs/plugin-fetch). See [which imports it rewrites](/docs/6.x/reference/jsx#inline-sources).
:::

### `shared`

:::field{type="{ path: string }"}
Directory for schemas that several configs of an [array](#multiple-configurations-array) define identically. Kubb writes each one once under `path`, resolved against [`root`](#root), and other generated files import it from there. Default: none.

When both specs of the [array example](#multiple-configurations-array) define `Name`, Kubb writes `src/gen/common/types/Name.ts` once, and `src/gen/animals/types/Animal.ts` imports it.

> [!IMPORTANT]
> In every config that shares schemas:
>
> - Set the same `shared` value.
> - Keep `path` outside every `output.path`.
> - Set the same plugin options, or the last write of a shared file wins, with a warning.

- A schema defined differently is shared by the largest matching group. The others keep a copy, and Kubb warns with its name.
- A plugin with `output.mode: 'file'` or a custom `file.path` shares nothing. Neither does a managed Studio runner.
- Barrels re-export the shared schemas a config defines. The shared directory gets no barrels.
- [`output.format`](#outputformat), [`output.lint`](#outputlint), and [`output.clean`](#outputclean) apply to the shared directory too.
:::

### `plugins`

:::field{type="Array<Plugin>"}
The plugins to run, in any order. Kubb runs a plugin after the ones it depends on, and stops with [`KUBB_MISSING_DEPENDENCY`](/docs/6.x/reference/diagnostics#kubb-missing-dependency) when a required one is missing. See [Shared plugin options](/docs/6.x/reference/plugin-options). Default: `[]`.
:::

### `adapter`

:::field{type="Adapter"}
Turns the input into Kubb's AST. Default: `adapterOas()`, the [OpenAPI adapter](/extensions/kubb-labs/adapter-oas) bundled with `kubb`.

To set its [options](/extensions/kubb-labs/adapter-oas/options), such as `adapterOas({ validate: true })`, install and import `@kubb/adapter-oas`. `kubb` does not re-export it.
:::

### `root`

:::field{type="string"}
The project root that `input` and `output.path` resolve against. Default: the config file's folder, or the folder above `.config/` or `configs/`. A relative `root` resolves from that folder.
:::

### `diagnostics`

:::field{type="{ ignore?: Array<ProblemCode> }"}
Warning and info [codes](/docs/6.x/reference/diagnostics) to hide, such as `{ ignore: ['KUBB_UNSUPPORTED_FORMAT'] }`. Kubb drops them from the terminal, the reports, and the `diagnostics` that `generate()` returns. Errors still show and fail the run. Default: none.
:::

::

::studio-cta{source="configuration-reference"}
::

## External `$ref` files {#external-refs}

- A relative `$ref` resolves from the folder of the input file, or from `root` for an object or inline input.
- An OpenAPI 3.2 `$self` changes the base.
- Every request for a URL input or a `$ref` URL stops after 30 seconds.

[Security](/docs/6.x/reference/security) lists what a `$ref` may read, and [Limit what a spec may read](/docs/6.x/how-to/recipes#security) how to limit it.
