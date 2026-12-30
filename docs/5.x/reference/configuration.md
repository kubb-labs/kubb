---
layout: doc
title: kubb.config.ts - Configuration reference
description: Reference for kubb.config.ts in Kubb v5. How Kubb finds and loads the config, the defaults defineConfig applies, and every top-level and output option.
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

Kubb loads the `--config` file, or else the first match in the working folder or a parent.

### Search order {#config-loading}

- In each folder, `.kubbrc.*` comes before `kubb.config.*`, and the folder before its `.config/` and `configs/` subfolders.
- Extensions are tried in the order `.ts`, `.mts`, `.cts`, `.js`, `.mjs`, `.cjs`.
- When nothing matches, the CLI stops and suggests `kubb init`.

The extension commands, such as `kubb add`, search the same way. See [Project files](/docs/5.x/reference/commands#project-files).

## Config formats

`defineConfig` takes an object, a Promise of one, an array, or a function that returns any of these. Each entry becomes one config with the [defaults](#defaults) filled in.

### Config function

A function can read how Kubb runs, such as watch mode:

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'

export default defineConfig(({ watch }) => ({
  input: './petStore.yaml',
  output: { path: './src/gen', clean: !watch },
}))
```

| Field      | Type                                           | Value                                                                                                                             |
| ---------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `input`    | `string \| undefined`                          | The [`kubb generate <input>`](/docs/5.x/reference/commands/generate#arguments) argument, which overrides [`config.input`](#input) |
| `watch`    | `boolean \| undefined`                         | `true` in [watch mode](/docs/5.x/reference/commands/generate#watch-mode)                                                          |
| `logLevel` | `'silent' \| 'info' \| 'verbose' \| undefined` | The current [`--log-level`](/docs/5.x/reference/commands/generate#options)                                                        |
| `config`   | `string \| undefined`                          | The [`--config`](/docs/5.x/reference/commands/generate#options) value, or `undefined`                                             |

### Multiple configurations (array)

An array, or a function that returns one, generates from several specs in one run, and [`shared`](#shared) generates their common schemas once. Kubb stops with `KUBB_INVALID_CONFIG` when the export, or what its function returns, is not a config object or a non-empty array.

```typescript twoslash [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'

const shared = { path: './src/gen/common' }

export default defineConfig([
  { input: './animals.json', output: { path: './src/gen/animals' }, shared, plugins: [pluginTs()] },
  { input: './fruits.json', output: { path: './src/gen/fruits' }, shared, plugins: [pluginTs()] },
])
```

## Defaults {#defaults}

`defineConfig` from `kubb/config` and `createKubb` from `kubb` fill these in. `createKubb` from `@kubb/core` applies only the rows marked core, with `root` as `process.cwd()` without a config file. [Build tool integrations](/docs/5.x/integrations/build-tools) apply all, and print only the run summary.

| Option                          | Default                                                                | Core |
| ------------------------------- | ---------------------------------------------------------------------- | ---- |
| `input`, `output.path`          | None. Required (`input` only with an adapter).                         |      |
| `output.clean`, `output.barrel` | `false`                                                                |      |
| `output.write`                  | `true`                                                                 | Yes  |
| `output.format`, `output.lint`  | `false`                                                                | Yes  |
| `output.defaultBanner`          | `'simple'`                                                             | Yes  |
| `output.extension`              | `{ '.ts': '' }`                                                        | Yes  |
| `plugins`                       | `pluginBarrel()`, appended when missing                                |      |
| `adapter`                       | `adapterOas()`                                                         |      |
| `storage`                       | `fsStorage()`                                                          | Yes  |
| `root`                          | The config file's folder, or the folder above `.config/` or `configs/` | Yes  |

## Top-level options

::field-group

### `name`

:::field{type="string"}
The run heading before the input, such as `petStore ./petStore.yaml`. Default: none, shown as `kubb`.
:::

### `input`

:::field{type="string | Record<string, unknown>"}
The spec to read. Required when an adapter is set, which `defineConfig` does by default. Default: none. Kubb detects the kind:

| Value                                                                                       | Read as                                  |
| ------------------------------------------------------------------------------------------- | ---------------------------------------- |
| An object                                                                                   | A parsed spec                            |
| A string starting with `{` or `[`, spanning lines, or opening with `openapi:` or `swagger:` | Inline JSON or YAML                      |
| A string starting with `git+`                                                               | A file in a git repository               |
| A URL string                                                                                | A remote spec                            |
| Any other string                                                                            | A file path, relative to [`root`](#root) |

A git input has the form `git+<repo>#<ref>:<path>`:

- `<ref>` is a branch, a tag, or a full commit SHA on hosts that fetch by SHA, such as GitHub and GitLab. Leave out `<ref>:` to use the default branch.
- Kubb runs a shallow `git fetch` into a temporary folder, so it needs `git` on the `PATH`. A private repository uses the local git credentials.

See [Read the spec from a git repository](/docs/5.x/how-to/recipes#read-the-spec-from-a-git-repository), and [External `$ref` files](#external-refs).
:::

### `output`

Where and how Kubb writes files. `output.mode`, `output.banner`, and `output.footer` exist only as [plugin options](/docs/5.x/reference/plugin-options#output).

#### `output.path`

:::field{type="string" required}
The folder for generated files, absolute or relative to `root`. Plugin output paths resolve inside it.
:::

#### `output.clean`

:::field{type="boolean"}
Empties `output.path`, and the [`shared`](#shared) directory when set, before generating. Default: `false`.

> [!WARNING]
> Use `clean: true` only on a generated-code folder. Kubb stops with [`KUBB_CLEAN_ROOT`](/docs/5.x/reference/diagnostics#kubb-clean-root) when `output.path` is the project root or a parent of it.
:::

#### `output.write`

:::field{type="boolean"}
Writes the generated files to disk. Default: `true`. Needs Kubb 5.45.3 or later.

With `false`, Kubb writes nothing to the project: it skips `output.clean` and [`kubb-lock.json`](/docs/5.x/reference/commands/generate#kubb-lock). It also skips `output.format`, `output.lint`, and `output.postGenerate` when set, and reports [`KUBB_OUTPUT_PASSES_SKIPPED`](/docs/5.x/reference/diagnostics#kubb-output-passes-skipped). Each file in the result of [`generate()`](/docs/5.x/reference/kit/engine#createkubb) then holds its printed source as `text`. It wins over [`storage`](#storage).

```typescript
import { createKubb } from 'kubb'
import { pluginTs } from '@kubb/plugin-ts'

const { files } = await createKubb({ input: './petStore.yaml', output: { path: './gen', write: false }, plugins: [pluginTs()] }).generate()

const text = files.find((file) => file.baseName === 'Pet.ts')?.text
```
:::

#### `output.format`

:::field{type="'auto' | 'prettier' | 'biome' | 'oxfmt' | 'bun' | false"}
The formatter for the generated files. `'auto'` runs the first installed of oxfmt, Biome, and Prettier. A tool name forces that tool, which reads its own config. `'bun'` runs [`bun fmt`](https://bun.com/docs/format), needs Bun 1.4.4 or later, and is never picked by `'auto'`. Default: `false`.
:::

#### `output.lint`

:::field{type="'auto' | 'eslint' | 'biome' | 'oxlint' | 'bun' | false"}
The linter for the generated files. `'auto'` runs the first installed of oxlint, Biome, and ESLint. A tool name forces that tool. `'bun'` runs [`bun lint --fix`](https://bun.com/docs/lint), needs Bun 1.5 or later, and is never picked by `'auto'`. Default: `false`.
:::

#### `output.postGenerate`

:::field{type="Array<string | { name?: string; command: string }>"}
Commands to run in order from `root` after formatting and linting, such as a type check. `{ name, command }` labels a step in the CLI output. Default: none.

```typescript
postGenerate: [{ name: 'types', command: 'npm run typecheck' }, 'biome check --write ./src/gen']
```

Kubb runs each command without a shell. Quotes group an argument, as in `--config="my config.json"`, but `&&`, pipes, `VAR=1 cmd`, and globs are plain text. To chain steps, run a package script with `npm run <script>`.

Format, lint, and `postGenerate` run only after a build without errors. A failing step reports [`KUBB_FORMAT_FAILED`](/docs/5.x/reference/diagnostics#kubb-format-failed), [`KUBB_LINT_FAILED`](/docs/5.x/reference/diagnostics#kubb-lint-failed), or [`KUBB_POST_GENERATE_FAILED`](/docs/5.x/reference/diagnostics#kubb-post-generate-failed).
:::

#### `output.barrel`

:::field{type="{ type: 'all' | 'named' } | false"}
The root `index.ts` at `output.path`, with the values of the plugin-level [`output.barrel`](/docs/5.x/reference/plugin-options#output-barrel). A plugin without its own `output.barrel` inherits it. Default: `false`, so no root `index.ts`. See [Add barrel files](/docs/5.x/how-to/recipes#barrel-files).
:::

#### `output.defaultBanner`

:::field{type="'simple' | 'full' | false"}
The notice at the top of each generated file. A plugin's [`output.banner`](/docs/5.x/reference/plugin-options#output-banner) replaces it. Default: `'simple'`.
:::

:::field{name="'simple'"}
A comment with `Generated by Kubb (https://kubb.dev/).` and `Do not edit manually.`
:::

:::field{name="'full'"}
Adds the `Source`, `Title`, and `OpenAPI spec version` lines, such as `Source: petStore.yaml`.
:::

:::field{name="false"}
Writes no banner.
:::

#### `output.extension`

:::field{type="Record<string, string>"}
The extension written on relative `import` and `export` specifiers. Each key is the extension of a generated file, and its value is the extension its relative specifiers get. `''` drops it. Package specifiers and file names on disk never change. Default: `{ '.ts': '' }`.

| Value                     | Writes                           | Use it when                                                                                   |
| ------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------- |
| `{ '.ts': '' }` (default) | `import { api } from './api'`    | A bundler or `moduleResolution: 'bundler'` resolves the files.                                |
| `{ '.ts': '.js' }`        | `import { api } from './api.js'` | You compile the output to ESM JavaScript.                                                     |
| `{ '.ts': '.ts' }`        | `import { api } from './api.ts'` | Node.js runs the `.ts` files directly, or you compile with `rewriteRelativeImportExtensions`. |

One map covers every file. Add a `.tsx` key for `.tsx` files, such as `{ '.ts': '.js', '.tsx': '.js' }`. Specifiers in a file whose extension has no key lose their extension, and a relative specifier without an extension stays unchanged.

The map also applies to the templates a plugin copies into the output, such as the `.kubb/` files of [`@kubb/plugin-fetch`](/extensions/kubb-labs/plugin-fetch). In a copied template, Kubb rewrites the leading `import` and `export … from` statements. A side-effect import such as `import './setup.ts'`, an import with attributes, and every statement after one of them stay as written, so the template keeps its evaluation order.
:::

### `shared`

:::field{type="{ path: string }"}
Directory for schemas that several configs of an [array](#multiple-configurations-array) define identically. Kubb writes each one once under `path`, resolved against [`root`](#root), and other generated files import it from there. Give every config the same value. Default: none.

When `animals.json` and `fruits.json` in the [array example](#multiple-configurations-array) both define `Name`, Kubb writes `src/gen/common/types/Name.ts` once, and `src/gen/animals/types/Animal.ts` imports it.

- A schema defined differently is shared by the largest matching group. The others keep a copy, and Kubb warns with its name.
- A plugin with `output.mode: 'file'` or a custom `file.path` shares nothing. Neither does a managed Studio runner.
- Barrels re-export the shared schemas a config defines. The shared directory gets no barrels.
- [`output.format`](#outputformat), [`output.lint`](#outputlint) and [`output.clean`](#outputclean) apply to the shared directory too.
- Keep `path` outside every `output.path`, and give the configs the same plugin options, or the last write of a shared file wins, with a warning.
:::

### `plugins`

:::field{type="Array<Plugin>"}
The plugins to run, in dependency order. A missing required dependency fails with [`KUBB_MISSING_DEPENDENCY`](/docs/5.x/reference/diagnostics#kubb-missing-dependency). See [Shared plugin options](/docs/5.x/reference/plugin-options). Default: `[]`, with `pluginBarrel()` appended when missing.
:::

### `adapter`

:::field{type="Adapter"}
Turns the input into Kubb's AST. For options, such as `adapterOas({ validate: true })`, install and import `@kubb/adapter-oas`, which `kubb` does not re-export. See the [adapter options](/extensions/kubb-labs/adapter-oas/options). Default: `adapterOas()`, the [OpenAPI adapter](/extensions/kubb-labs/adapter-oas) bundled with `kubb`.
:::

### `storage`

:::field{type="Storage"}
Where generated files go, such as `memoryStorage()` from `kubb/kit`. See [Storage](/docs/5.x/introduction/architecture#storage) for a custom backend. Default: `fsStorage()`, which writes to disk.

> [!WARNING]
> Deprecated, and removed in Kubb v6. Replace `memoryStorage()` with [`output.write: false`](#outputwrite). See [Deprecations](/docs/5.x/reference/deprecations#ready-for-v6).
:::

### `root`

:::field{type="string"}
The project root that `input` and `output.path` resolve against. Default: the config file's folder, or the folder above `.config/` or `configs/`. A relative `root` resolves from that folder.
:::

### `diagnostics`

:::field{type="{ ignore?: Array<ProblemCode> }"}
[Diagnostic codes](/docs/5.x/reference/diagnostics) to hide, such as `diagnostics: { ignore: ['KUBB_UNSUPPORTED_FORMAT'] }`. `ignore` drops listed warnings and info from the terminal, the reports, and `safeBuild().diagnostics`. Errors still show and fail the run. Default: none.
:::

### `security`

:::field{type="{ read?: boolean | { allow?: Array<string>; deny?: Array<string>; extensions?: Array<string> }; net?: boolean | { public?: boolean; allow?: Array<string>; deny?: Array<string>; proxy?: boolean; transport?: Transport } }"}
Limits which local files (`read`) and hosts (`net`) a `$ref` may read, such as `security: { read: { allow: ['../shared-schemas'] } }`. Once set, Kubb starts from the [built-in rules](/docs/5.x/reference/security#built-in): files inside `root`, public hosts only, and secret files such as `.env` always refused. A refused file or host fails the run with [`KUBB_ACCESS_REFUSED`](/docs/5.x/reference/diagnostics#kubb-access-refused). Default: none, so `kubb generate` reads every file and host.

[Security](/docs/5.x/reference/security) lists every setting, and [Limit what a spec may read](/docs/5.x/how-to/recipes#security) has a config for each common case.
:::

::

::studio-cta{source="configuration-reference"}
::

## Less common cases {#less-common-cases}

### External `$ref` files {#external-refs}

- A relative `$ref` resolves from the folder of the input file.
- An object or inline input has no file, so its refs resolve from `root`.
- An OpenAPI 3.2 `$self` changes the base.
- Every request for a URL input or a `$ref` URL stops after 30 seconds.

What a `$ref` may read depends on where Kubb runs:

| Run                                                 | Local `$ref` files                              | `$ref` URLs          |
| --------------------------------------------------- | ----------------------------------------------- | -------------------- |
| `kubb generate` without [`security`](#security)     | Any file                                        | Any host             |
| `kubb generate` with `security`                     | What the rules allow                            | What the rules allow |
| A URL input                                         | None, so a fetched spec cannot read local files | As above             |
| A self-hosted Kubb Studio runner without `security` | Files inside the project or the input's folder  | Public hosts only    |
| A hosted (managed) Kubb Studio runner               | Files in the repository of a git input          | Public hosts only    |

[Security](/docs/5.x/reference/security#net) defines a public host. Kubb checks each redirect against the same rules.

To fix a refused `$ref`, move the file into the project, inline the schema, or, except on a hosted runner, allow its folder with `read` or its host with `net.allow` in [`security`](#security).

### kubb validate

Beyond [Which adapter runs](/docs/5.x/reference/commands/validate#which-adapter-runs), `kubb validate`:

- Fails when a config entry has no adapter.
- Resolves a local path from the entry's `root`, or the current folder.
- Validates an adapter and input pair once when an array config repeats it.
- Passes a URL or git input unchanged. A git input is fetched into a temporary folder, validated, and deleted.
