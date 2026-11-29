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

## How Kubb loads a config

Kubb loads the `--config` file. Without one, it loads the first `kubb.config.ts` or variant, such as `.kubbrc.ts`, in the working folder or a parent. See [Config loading](#config-loading).

## Config formats

`defineConfig` takes an object, a Promise of one, an array, or a function that returns any of these.

### Config function

Pass a function when the config depends on how Kubb runs, such as watch mode:

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'

export default defineConfig(({ watch }) => ({
  input: './petStore.yaml',
  output: { path: './src/gen', clean: !watch },
}))
```

The function gets the CLI context:

| Field       | Type                                           | Value                                                                                                                             |
| ----------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `input`     | `string \| undefined`                          | The [`kubb generate <input>`](/docs/5.x/reference/commands/generate#arguments) argument, which overrides [`config.input`](#input) |
| `watch`     | `boolean \| undefined`                         | `true` in [watch mode](/docs/5.x/reference/commands/generate#watch-mode)                                                          |
| `logLevel`  | `'silent' \| 'info' \| 'verbose' \| undefined` | The current [`--log-level`](/docs/5.x/reference/commands/generate#options)                                                        |
| `reporters` | `Array<ReporterName> \| undefined`             | The [`--reporter`](/docs/5.x/reference/commands/generate#reporters) names, such as `['json']`                                     |
| `config`    | `string \| undefined`                          | The [`--config`](/docs/5.x/reference/commands/generate#options) value, or `undefined`                                             |

### Multiple configurations (array)

Pass an array to generate from several specs in one run. A config function can return an array too.

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'

export default defineConfig([
  { name: 'petStore', input: './petStore.yaml', output: { path: './src/gen/petStore' }, plugins: [pluginTs()] },
  { name: 'stripe', input: './stripe.yaml', output: { path: './src/gen/stripe' }, plugins: [pluginTs()] },
])
```

When the specs define the same schemas, set [`shared`](#shared) to generate those once.

## Defaults {#defaults}

`defineConfig` from `kubb/config` and `createKubb` from `kubb` fill in these defaults for every option you leave out.

| Option                 | Default                                                                          |
| ---------------------- | -------------------------------------------------------------------------------- |
| `input`                | None. Required with an adapter.                                                  |
| `output.path`          | None. Required.                                                                  |
| `output.clean`         | `false`                                                                          |
| `output.format`        | `false`                                                                          |
| `output.lint`          | `false`                                                                          |
| `output.barrel`        | `false`, so no root `index.ts`                                                   |
| `output.defaultBanner` | `'simple'`                                                                       |
| `plugins`              | `pluginBarrel()`, appended when missing                                          |
| `adapter`              | `adapterOas()`, the bundled [OpenAPI adapter](/extensions/kubb-labs/adapter-oas) |
| `parsers`              | `[parserTs(), parserTsx(), parserMd()]`                                          |
| `storage`              | `fsStorage()`                                                                    |
| `root`                 | The config file's folder, or the folder above `.config/` or `configs/`           |
| `reporters`            | `[cli, json, file, html]`                                                        |

When you call `createKubb` yourself, `root` defaults to `process.cwd()`. `createKubb` from `@kubb/core` applies fewer defaults. The build tool integrations run fewer reporters. See [Config loading](#config-loading).

## Top-level options

::field-group

### `name`

:::field{type="string"}
The run heading the CLI prints before the input, such as `petStore ./petStore.yaml`. Unnamed configs show as `kubb`.
:::

### `input`

:::field{type="string | Record<string, unknown>"}
Where Kubb reads your spec. Required when an adapter is set, as `defineConfig` does by default. Kubb detects the kind:

| Value                                                                                       | Read as                                  |
| ------------------------------------------------------------------------------------------- | ---------------------------------------- |
| An object                                                                                   | A parsed spec                            |
| A string starting with `{` or `[`, spanning lines, or opening with `openapi:` or `swagger:` | Inline JSON or YAML                      |
| A string starting with `git+`                                                               | A file in a git repository               |
| A URL string                                                                                | A remote spec                            |
| Any other string                                                                            | A file path, relative to [`root`](#root) |

A git input is `git+<repo>#<ref>:<path>` and needs `git` on the `PATH`.

::::code-group

```typescript [File path]
import { defineConfig } from 'kubb/config'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen' },
})
```

```typescript [URL]
import { defineConfig } from 'kubb/config'

export default defineConfig({
  input: 'https://petstore3.swagger.io/api/v3/openapi.json',
  output: { path: './src/gen' },
})
```

```typescript [Git]
import { defineConfig } from 'kubb/config'

export default defineConfig({
  input: 'git+https://github.com/org/api.git#v2:specs/openapi.yaml',
  output: { path: './src/gen' },
})
```

```typescript [Inline YAML]
import { defineConfig } from 'kubb/config'

export default defineConfig({
  input: `
openapi: 3.1.0
info:
  title: Pet Store
  version: 1.0.0
paths: {}
`,
  output: { path: './src/gen' },
})
```

```typescript [Object]
import { defineConfig } from 'kubb/config'
import spec from './petStore.json' with { type: 'json' }

export default defineConfig({
  input: spec,
  output: { path: './src/gen' },
})
```

::::

See [Git input](#git-input) for refs and credentials, and [External `$ref` files](#external-refs).
:::

### `output`

Where and how Kubb writes files. `output.mode`, `output.banner`, and `output.footer` are [plugin options](/docs/5.x/reference/plugin-options#output) only.

#### `output.path`

:::field{type="string" required}
The folder for generated files, absolute or relative to `root`. Plugin output paths resolve inside it.
:::

#### `output.clean`

:::field{type="boolean"}
Remove every file in `output.path` before generating, and in the [`shared`](#shared) directory when one is set. Default: `false`.

> [!WARNING]
> Use `clean: true` only on a generated-code folder. Kubb stops with [`KUBB_CLEAN_ROOT`](/docs/5.x/reference/diagnostics#kubb-clean-root) when `output.path` is the project root or a parent of it.
:::

#### `output.format`

:::field{type="'auto' | 'prettier' | 'biome' | 'oxfmt' | false"}
The formatter for the generated files. Default: `false`.

`'auto'` runs the first installed of oxfmt, Biome, and Prettier. A tool name forces that tool, which reads its own config.
:::

#### `output.lint`

:::field{type="'auto' | 'eslint' | 'biome' | 'oxlint' | false"}
The linter for the generated files. Default: `false`.

`'auto'` runs the first installed of oxlint, Biome, and ESLint. A tool name forces that tool.
:::

#### `output.postGenerate`

:::field{type="Array<string | { name?: string; command: string }>"}
Commands to run in order from `root` after formatting and linting, such as a type check. `{ name, command }` labels a step in the CLI output.

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'

export default defineConfig({
  input: './petStore.yaml',
  output: {
    path: './src/gen',
    postGenerate: [{ name: 'types', command: 'npm run typecheck' }, 'biome check --write ./src/gen'],
  },
})
```

Format, lint, and `postGenerate` run only after a build without errors. A failing step reports [`KUBB_FORMAT_FAILED`](/docs/5.x/reference/diagnostics#kubb-format-failed), [`KUBB_LINT_FAILED`](/docs/5.x/reference/diagnostics#kubb-lint-failed), or [`KUBB_POST_GENERATE_FAILED`](/docs/5.x/reference/diagnostics#kubb-post-generate-failed).
:::

#### `output.barrel`

:::field{type="{ type: 'all' | 'named' } | false"}
The root `index.ts` at `output.path`: `{ type: 'named' }` or `{ type: 'all' }`, as on the plugin-level [`output.barrel`](/docs/5.x/reference/plugin-options#output-barrel). Default: `false`. A plugin without its own `output.barrel` inherits it. See [Add barrel files](/docs/5.x/how-to/recipes#barrel-files).
:::

#### `output.defaultBanner`

:::field{type="'simple' | 'full' | false"}
The notice Kubb writes at the top of each generated file. Default: `'simple'`. A plugin's [`output.banner`](/docs/5.x/reference/plugin-options#output-banner) replaces it.

::::code-group

```typescript [simple]
/**
 * Generated by Kubb (https://kubb.dev/).
 * Do not edit manually.
 */
```

```typescript [full]
/**
 * Generated by Kubb (https://kubb.dev/).
 * Do not edit manually.
 * Source: petStore.yaml
 * Title: Pet Store
 * OpenAPI spec version: 1.0.0
 */
```

```typescript [false]
// no banner
```

::::

:::

### `shared`

:::field{type="{ path: string }"}
Directory for schemas that several configs of an [array](#multiple-configurations-array) define identically. Kubb writes each one once under `path`, resolved against [`root`](#root), and every other generated file imports it from there. Give every config the same value:

```typescript twoslash [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { pluginTs } from '@kubb/plugin-ts'
import { pluginZod } from '@kubb/plugin-zod'

const shared = { path: './src/gen/common' }

export default defineConfig([
  {
    input: './animals.json',
    output: { path: './src/gen/animals' },
    shared,
    plugins: [pluginTs(), pluginZod()],
  },
  {
    input: './fruits.json',
    output: { path: './src/gen/fruits' },
    shared,
    plugins: [pluginTs(), pluginZod()],
  },
])
```

When `animals.json` and `fruits.json` both define `Name`, Kubb writes `src/gen/common/types/Name.ts` once, and `src/gen/animals/types/Animal.ts` imports it.

- When configs define a schema differently, the largest matching group shares it, the others keep their own copy, and Kubb warns with its name.
- A plugin with `output.mode: 'file'` or a custom `file.path` shares nothing. Neither does a sandbox or managed Studio agent.
- Barrels re-export the shared schemas a config defines. The shared directory gets no barrels.
- [`output.format`](#outputformat), [`output.lint`](#outputlint) and [`output.clean`](#outputclean) apply to the shared directory too.
- Keep `path` outside every `output.path`, and give the configs the same plugin options. Kubb warns when two configs write a shared file differently, and the last one wins.
:::

### `plugins`

:::field{type="Array<Plugin>"}
The plugins to run, in dependency order. Default: `[]`, with `pluginBarrel()` appended when missing. A missing required dependency fails with [`KUBB_MISSING_DEPENDENCY`](/docs/5.x/reference/diagnostics#kubb-missing-dependency). See [Shared plugin options](/docs/5.x/reference/plugin-options).
:::

### `adapter`

:::field{type="Adapter"}
Turns your input into Kubb's AST. Default: `adapterOas()`, bundled with `kubb`.

To pass options, such as `adapterOas({ validate: false })`, install and import `@kubb/adapter-oas`. `kubb` does not re-export it. See the [adapter options](/extensions/kubb-labs/adapter-oas/options).
:::

### `parsers`

:::field{type="Array<Parser>"}
Turn file nodes into source text, each for the extensions in its `extNames`. Default: `[parserTs(), parserTsx(), parserMd()]`, bundled with `kubb`. A list you pass replaces the default. See [`@kubb/parser-ts`](/extensions/kubb-labs/parser-ts).

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'
import { parserTs, parserTsx } from '@kubb/parser-ts'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen' },
  parsers: [parserTs(), parserTsx()],
})
```
:::

### `storage`

:::field{type="Storage"}
Where generated files go. Default: `fsStorage()`, which writes to disk. `memoryStorage()` from `kubb/kit` keeps them in memory. See [Storage](/docs/5.x/introduction/architecture#storage) for a custom backend.
:::

### `root`

:::field{type="string"}
The project root that `input` and `output.path` resolve against. Default: the config file's folder, or the folder above `.config/` or `configs/`. A relative `root` resolves from that folder. See [Config loading](#config-loading) for `createKubb`.
:::

### `reporters`

:::field{type="Array<Reporter>"}
The reporters a run can use. Default: the built-in `cli`, `json`, `file`, and `html` reporters. The [`--reporter`](/docs/5.x/reference/commands/generate#reporters) flag picks which ones run and defaults to `cli`.
:::

### `diagnostics`

:::field{type="{ ignore?: Array<string> }"}
Diagnostic codes to hide. `ignore` drops warnings and info with a listed code from the terminal, the reports, and `safeBuild().diagnostics`. Errors still show and still fail the run. See [Diagnostics](/docs/5.x/reference/diagnostics) for the codes.

```ts [kubb.config.ts]
export default defineConfig({
  diagnostics: { ignore: ['KUBB_UNSUPPORTED_FORMAT'] },
})
```
:::

### `security`

:::field{type="{ default?: SecuritySet; cli?: SecuritySet; ci?: SecuritySet; mcp?: SecuritySet; agent?: SecuritySet; sandbox?: SecuritySet; managed?: SecuritySet }"}
Which local files and hosts a `$ref` in the spec may make Kubb read. Each key is a set for one kind of run, and `default` applies to every kind before that kind's own set. A refused `$ref` fails with [`KUBB_ACCESS_REFUSED`](/docs/5.x/reference/diagnostics#kubb-access-refused). See [Security rules](#security-rules) for the sets and the values.

```ts [kubb.config.ts]
export default defineConfig({
  security: {
    default: {
      read: { allow: ['../shared-schemas'], deny: ['fixtures/private/**'] },
      net: { allow: ['specs.corp.internal'], deny: ['*.example.org'] },
    },
    ci: { net: { proxy: true } },
  },
})
```
:::

::

::studio-cta{source="configuration-reference"}
::

## Less common cases {#less-common-cases}

### Config loading {#config-loading}

Without `--config`, `kubb generate` searches for a config file and turns its default export into one config per entry.

```mermaid
flowchart TD
  cli[kubb generate] --> flag{--config set?}
  flag -- yes --> load[Load that file]
  flag -- no --> search[Search the working folder, then each parent]
  search --> load
  load --> form{Default export}
  form -- function --> fn[Call it with the CLI context]
  form -- object or array --> list[One config per entry]
  fn --> list
  list --> defaults[defineConfig fills defaults]:::core
  defaults --> rootdir[Resolve root]
  rootdir --> gen[Generate each config]
```

- In each folder, `.kubbrc.*` comes before `kubb.config.*`, and the folder before its `.config/` and `configs/` subfolders.
- Extensions are tried in the order `.ts`, `.mts`, `.cts`, `.js`, `.mjs`, `.cjs`.
- When nothing matches, the CLI stops and suggests `kubb init`.

#### Root folder

Without [`root`](#root), the root is the config file's folder, or its parent for a config in `.config/` or `configs/`.

- A relative `root` resolves from that folder.
- `createKubb` without a config file uses `process.cwd()`.

#### Defaults outside the CLI

Without `kubb generate`, fewer [defaults](#defaults) apply:

- `createKubb` from `@kubb/core` applies only the `root`, `storage`, `output.format`, `output.lint`, and `output.defaultBanner` defaults.
- [Build tool integrations](/docs/5.x/integrations/build-tools) apply the `defineConfig` defaults, but run only the summary reporter.

#### Extension commands

`kubb add`, `kubb update`, `kubb list`, and `kubb remove` read `--config`, or search for a config as `kubb generate` does. With several config entries, `add` and `remove` edit the first one. See [Project files](/docs/5.x/reference/commands#project-files).

#### kubb validate

The adapter `kubb validate` runs depends on the config it finds. See [Which adapter runs](/docs/5.x/reference/commands/validate#which-adapter-runs).

| Situation                                       | Adapter                                                                                     |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| A config is found or passed                     | Each entry's adapter. A local path resolves from the entry's `root`, or the current folder. |
| A config entry has no adapter                   | None. The command fails.                                                                    |
| No config, or a found config that fails to load | `@kubb/adapter-oas`. A `--config` file that fails to load fails the command.                |

- An array config that repeats one adapter and input validates that pair once.
- A URL or git input is passed unchanged. A git input is fetched into a temporary folder, validated, and deleted.

### External `$ref` files {#external-refs}

When your spec points at another file with a relative `$ref`, Kubb resolves it from the input file's folder. An object or inline input has no file, so its refs resolve from `root`. An OpenAPI 3.2 `$self` changes the base.

Some runs refuse local files:

| Run                 | Local `$ref` files it reads                         |
| ------------------- | --------------------------------------------------- |
| A URL input         | None, so a fetched spec cannot read your files      |
| A Kubb Studio agent | Only files inside the project or the input's folder |
| A sandbox agent     | None                                                |
| A managed agent     | Only files in the repository of a git input         |

To fix a refused file, move it into the project, start your agent with [`--allow-file-refs`](/docs/5.x/reference/commands/studio#permissions), or inline the schema.

A Kubb Studio agent also refuses a `$ref` URL on a host that is not public, such as `localhost`, a private network address, or a cloud metadata address, and a redirect to such a host. It connects directly and does not use HTTP_PROXY or HTTPS_PROXY. `--allow-file-refs` lifts this limit too. A sandbox or managed agent applies the same limit to a URL input.

Every request for a URL input or a `$ref` URL stops after 30 seconds.

### Security rules {#security-rules}

The [`security`](#security) option holds one set per kind of run. Without it, `kubb generate` and `unplugin-kubb` read every file and host. The MCP server always applies its built-in set. So does a Kubb Studio agent, unless it runs with `--allow-file-refs` and the config sets no `security`.

| Set | When it applies | Built-in rules |
| --- | --- | --- |
| `default` | Every kind of run, before the kind's own set | Local files inside `root` and the input's folder, public hosts |
| `cli` | `kubb generate` on your machine, and `unplugin-kubb` | Any host |
| `ci` | `kubb generate` on a CI runner | The `default` rules |
| `mcp` | The Kubb MCP server | The `default` rules |
| `agent` | A Kubb Studio agent you host | The `default` rules |
| `sandbox` | A shared Kubb Studio agent | No local file |
| `managed` | A hosted Kubb Studio agent | Only files in the repository of a git input |

Each set has `read` for local files and `net` for hosts. A value is `false` for nothing, a list for only those entries, an object, or `true` for anything.

| Setting | Default | What it does |
| --- | --- | --- |
| `read.allow` | `['.']` | Folders or globs a `$ref` file must be inside, relative to `root` |
| `read.deny` | Secret files | Globs that are refused inside `allow` too |
| `read.extensions` | `.json`, `.yaml`, `.yml`, `.md` | The endings a `$ref` file must have. Not checked when `read` is `true` |
| `net.public` | `true` | Allows every host whose addresses are all public |
| `net.allow` | `[]` | Hosts that are always allowed, private ones too: `host`, `*.host`, `host:port`, or an IP address |
| `net.deny` | `[]` | Hosts that are always refused |
| `net.proxy` | `false` | Sends requests through HTTP_PROXY or HTTPS_PROXY, and checks the hostname only. A host on NO_PROXY gets a direct connection with the address check. Needs Node 22.21, Node 24.5, Bun 1.4, or later |
| `net.transport` | `nodeTransport` | The code that opens the connection |

- The sets apply in this order: the built-in `default`, the built-in set of the kind, your `default`, then your set of the kind. So your `default: { net: false }` also closes a `cli` run.
- Your lists add to the built-in ones, and a deny wins over an allow. No set can remove a built-in deny.
- An object with only `deny`, `proxy`, or `transport` keeps an earlier `true` or `false`. After an earlier `false`, an object opens only what it lists.
- A glob takes `*`, `**`, `?`, and one `{a,b}` group. It has no `[abc]` class and no `!` negation, and it matches upper and lower case as written. A pattern without a slash matches the file name in any folder.
- A `NO_PROXY` entry is `host`, `.host`, `host:port`, or `*`. An address range such as `10.0.0.0/8` is not matched.
- `kubb validate` applies the same rules as `kubb generate`.
- Secret files are always refused: `.env`, `.env.*`, key and certificate files, `.npmrc`, `.netrc`, `credentials*.json`, `secret.*`, `secrets.*`, `token.json`, `auth.json`, `kubeconfig*`, `*.tfvars`, and anything under `.git`, `.ssh`, `.aws`, `.kube`, `.gnupg`, `.docker`, or `.kubb`.
- The `input` your config names is always read. Its folder is readable, and every URL on the origin of a URL input is allowed. The host of a git input is allowed the same way, and a git repository on a host the `net` rules refuse is not fetched.
- `sandbox` and `managed` take only what closes a run from your `default` set: deny lists, `false`, and `net.public: false`. To open one of them, set `sandbox` or `managed` itself.
- On a Kubb Studio agent without [`--allow-file-refs`](/docs/5.x/reference/commands/studio#permissions), `security` can only close the run further, with deny rules, `false`, and `net.public: false`. A `$ref` to the host of a URL input then gets the address check. With the flag, `security` decides what opens, and everything opens when the config sets no `security`.
- The MCP server lets `security` only close the run further, since the AI client may have written the config.

### Git input {#git-input}

For a spec in a git repository, write `input` as `git+<repo>#<ref>:<path>`.

- `<ref>` is a branch, a tag, or a full commit SHA on hosts that fetch by SHA, such as GitHub and GitLab.
- Leave out `<ref>:` to use the default branch.
- Kubb runs a shallow `git fetch` into a temporary folder. It needs `git` on the `PATH`. For a private repository, it uses your git credentials.

See [Read the spec from a git repository](/docs/5.x/how-to/recipes#read-the-spec-from-a-git-repository) for a config.
