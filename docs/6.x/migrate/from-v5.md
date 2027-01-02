---
layout: doc
title: Migrate Kubb v5 to v6 - Node.js 24 and removed APIs
description: Upgrade a Kubb v5 project or plugin to v6. Covers the Node.js 24 requirement, the ESM-only packages, the removed options and APIs, and plugins that support both versions.
outline:
  - 2
  - 3
order: 4
navigation:
  title: Upgrade to v6
  icon: i-iconoir-transition-up
---

# Upgrade from v5 to v6

## Who this is for

Projects and plugins on Kubb v5. On v4, [upgrade to v5](/docs/5.x/migrate/from-v4) first.

Every project needs [Node.js 24 or later](#update-node). Look for what else you use. The last three rows are only for code that calls or extends Kubb.

| You use                                           | In v6                                           | Read                                            |
| ------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------- |
| The path of a `.cjs` file in a Kubb package       | Fails                                           | [ESM only](#esm-only)                           |
| `parsers` or `@kubb/parser-ts`                    | `parsers` fails                                 | [Parsers](#parsers)                             |
| `storage`                                         | Fails                                           | [Storage](#storage)                             |
| `kubb-lock.json`, `--check`, `--force`            | The flags fail                                  | [Lockfile](#lockfile)                           |
| `security` or `KUBB_REGISTRY`                     | `security` fails, **no error** for the variable | [Security](#security)                           |
| The Docker runner                                 | **No error**, old variables ignored             | [Docker runner](#docker-runner)                 |
| `unplugin-kubb/vite` or another bundler import    | Fails                                           | [Build tool plugins](#build-tool-plugins)       |
| Kubb in a Vite, Nuxt, or Astro dev server         | Generates when the server starts                | [Build tool plugins](#build-tool-plugins)       |
| `kubb studio` with a system keychain              | The pairing can stop working                    | [Kubb Studio pairing](#studio-pairing)          |
| Scripts that run `kubb add` or `kubb studio pair` | Other exit codes, and some flags fail           | [Scripts that run the CLI](#cli-scripts)        |
| `createKubb` in a script or test                  | `build()` and `safeBuild()` fail                | [Run a build from code](#run-a-build-from-code) |
| `kubb.hooks.hook()` or `@kubb/studio`             | **Type error**, `kubb.hooks` is removed         | [Hooks](#hooks)                                 |
| Your own plugin, adapter, or code in the config   | Removed APIs fail                               | [Plugin authors](#plugin-authors)               |

None of these? Your config needs no change, and the generated code stays the same, except for:

- **The `'full'` banner.** With `output.defaultBanner: 'full'`, it says `Version:` instead of `OpenAPI spec version:`.
- **A request or response body with `schema: false`.** Its type is `never`. v5 left out the request body and typed the response as `unknown`.
- **`default: null` next to a `$ref` or `allOf`.** Kubb keeps it. v5 used the default of the referenced schema when the property was not nullable.
- **A binary property named `schema` in a property named `content`.** It is now a `Blob`. v5 typed it as `unknown`.
- **`include: []` next to `exclude` or `override`.** Kubb generates every operation. v5 generated none.

Otherwise, type-check your config and code, then run `kubb generate`. Kubb stops before it reads the spec when the config still has:

- `parsers`, `storage`, or `security`, with [`KUBB_INVALID_CONFIG`](/docs/6.x/reference/diagnostics#kubb-invalid-config).
- A call to `fsStorage()` or `memoryStorage()`, with [`KUBB_CONFIG_FAILED`](/docs/6.x/reference/diagnostics#kubb-config-failed).

> [!IMPORTANT]
> v6 is in beta. npm serves it under the `beta` tag, and `npm install kubb` still installs v5.

::steps{level="2"}

## Update Node.js {#update-node}

Use Node.js 24 or later on your machine, in CI, and in Docker images. Kubb stops with an error on an older version, such as 22.

On Node.js 26, use 26.15.1 or later. The Kubb CLI does not run on 26.0.0 to 26.15.0, which have CVE-2026-143945.

```diff [.github/workflows/ci.yml]
  - uses: actions/setup-node@v5
    with:
-     node-version: 22
+     node-version: 24
```

## Clear the deprecations on v5 {#clear-the-deprecations}

1. Update to the latest v5 and run `kubb generate`.
2. Fix every [`KUBB_DEPRECATED`](/docs/5.x/reference/diagnostics#kubb-deprecated) warning.
3. Look up your custom code in [Deprecations](/docs/5.x/reference/deprecations), since most removed APIs show no warning. Most replacements already work in v5.

## Update the packages {#update-the-packages}

Install the beta of `kubb` and the latest version of each plugin:

::code-group{sync="package-manager"}

```shell [pnpm]
pnpm add -D kubb@beta @kubb/adapter-oas@beta @kubb/plugin-ts@latest
```

```shell [npm]
npm install --save-dev kubb@beta @kubb/adapter-oas@beta @kubb/plugin-ts@latest
```

```shell [yarn]
yarn add -D kubb@beta @kubb/adapter-oas@beta @kubb/plugin-ts@latest
```

```shell [bun]
bun add -d kubb@beta @kubb/adapter-oas@beta @kubb/plugin-ts@latest
```

::

The same release of an official plugin runs on v5 and v6, so update every plugin you use to `@latest`, such as `@kubb/plugin-zod`. Packages released together with `kubb` need `@beta`, such as `unplugin-kubb`. A community plugin must support v6: check its page in the [extension registry](/extensions).

On `6.0.0-beta.2` or earlier, npm users run one more command. Without it, `kubb generate` can fail with `Cannot find module '@kubb/renderer-jsx'`:

```shell
npm dedupe
```

With Yarn Plug'n'Play, add `@kubb/kit` and `@kubb/renderer-jsx` in the same version as `kubb`. On `6.0.0-beta.2` or earlier, also add `@kubb/ast`.

### Monorepos with both v5 and v6 {#monorepos-with-both-versions}

A monorepo can upgrade one package at a time, but some package managers then give a plugin the wrong Kubb version. `kubb generate` fails in one of the packages, or generates no files without an error.

- **pnpm and Bun:** add `@kubb/kit` and `@kubb/renderer-jsx` to each package that uses Kubb, in the same version as its `kubb`. Bun also needs isolated installs, the default for a new monorepo.
- **npm and Yarn 1:** upgrade all packages at the same time.
- **Yarn 4 with `nodeLinker: node-modules`:** nothing to do.

## Verify the upgrade {#verify-the-upgrade}

Run `kubb generate`, then `git status`. It lists each file v6 writes differently than v5 did.

::

## Kubb Studio pairing {#studio-pairing}

`kubb` no longer installs `@napi-rs/keyring`, the library that reads the system keychain. v5 kept the key of a paired project there. Without that key, Kubb Studio refuses the pairing. Do one of these:

- **Keep the pairing.** Install the library next to `kubb`, such as with `npm install --save-dev @napi-rs/keyring`.
- **Pair again.** Run `kubb studio pair`. The key and the token then go in a [file in `KUBB_HOME`](/docs/6.x/reference/commands/studio#less-common-cases).

A project that keeps its key in that file already, such as in Docker or over SSH, needs no change.

## Scripts that run the CLI {#cli-scripts}

The flags of `kubb generate` that are gone are in [Lockfile and `--check`](#lockfile). These changed too:

| Command                                | In v6                                                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `kubb add`, `kubb update`, `kubb init` | Exit with `3` in place of `1` when an extension is installed, but one of its runtime libraries is not        |
| `kubb add`, `kubb init`                | Add a plugin without checking that another one provides `types`. If it needs them, `kubb generate` fails.    |
| `kubb add`, `kubb remove` without ids  | Exit with `2` when an AI coding agent runs them, also in a terminal. Pass the ids.                           |
| Any command with a spinner             | Exits with `130` on Ctrl+C. v5 exited with `0`.                                                              |
| `kubb studio pair`                     | Refuses `--allow-*`, `--config`, and `--attach`, which did nothing. Pass `--allow-*` to `kubb studio start`. |

## Barrel files {#barrel-files}

Kubb writes the barrel files itself, and `@kubb/plugin-barrel` is removed. There is no v6 release of it. `output.barrel` on `defineConfig` and on each plugin works as before. See [Barrel files](/docs/6.x/reference/barrels).

```diff [kubb.config.ts]
- import { pluginBarrel } from '@kubb/plugin-barrel'

  export default defineConfig({
    output: { path: './src/gen', barrel: { type: 'named' } },
-   plugins: [pluginTs(), pluginBarrel()],
+   plugins: [pluginTs()],
  })
```

- Kubb v6 skips a `pluginBarrel()` of Kubb v5 in `plugins`, so the same config runs on both versions while you migrate.
- Once you are on Kubb v6, remove `pluginBarrel()` from `plugins` and uninstall `@kubb/plugin-barrel`.
- `BarrelType`, `BarrelConfig`, and `PluginBarrelConfig` are exported from `@kubb/core`.
- `Kubb.ConfigOptionsRegistry` and `Kubb.PluginOptionsRegistry` are removed, because `output.barrel` is part of the config and plugin types.

## ESM only {#esm-only}

- `import`, `require('kubb')`, `kubb.config.cts`, and `kubb.config.cjs` still work.
- Kubb's own packages have no `.cjs` files. Replace a path such as `node_modules/kubb/dist/index.cjs` with `kubb`.

## Parsers {#parsers}

Kubb now prints the files itself.

1. Uninstall `@kubb/parser-ts`.
2. Move `extension` to [`output.extension`](/docs/6.x/reference/configuration#outputextension):

```diff [kubb.config.ts]
- import { parserTs } from '@kubb/parser-ts'
- output: { path: './src/gen' },
- parsers: [parserTs({ extension: { '.ts': '.js' } })],
+ output: { path: './src/gen', extension: { '.ts': '.js' } },
```

::collapsible{name="changes for custom parsers, printers, and tests"}

- A custom parser has no replacement, and `defineExtension` no longer takes `kind: 'parser'`.
- In a [`printer`](/docs/6.x/how-to/customize) handler, return a string instead of a TypeScript compiler node.
- In a test, replace `parserTs().parse(file)` with `createFilePrinter().print(file)` from `@kubb/core`.

::

## Storage {#storage}

| In v5                                                    | In v6                                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `storage: fsStorage()`, the old default                  | Remove it. A config that still calls it does not load.                         |
| `memoryStorage()`                                        | [`output.write: false`](/docs/6.x/reference/configuration#outputwrite)         |
| `defineStorage`, `createStorage`, and the `Storage` type | `output.write: false` in a script that uploads each `file.text`, such as to S3 |
| `kubb.storage`, or `storage` in a result or hook payload | `files` in the result of `generate()`                                          |

```diff [plugin.test.ts]
- import { memoryStorage } from 'kubb/kit'
- const { files, storage } = await createKubb({ input, output: { path: './gen' }, storage: memoryStorage() }).build()
- const source = await storage.readItem(files[0]!.path)
+ const { files } = await createKubb({ input, output: { path: './gen', write: false } }).generate()
+ const source = files[0]?.text
```

`output.write: false` also skips `output.clean`, the formatter, the linter, and `output.postGenerate`.

## Lockfile and `--check` {#lockfile}

Kubb has no `kubb-lock.json` anymore, so every `kubb generate` generates, formats, and lints.

1. Delete `kubb-lock.json`, also from `.gitattributes`.
2. In CI, replace `--check` with a run and a git diff of your output folder:

   ```diff [.github/workflows/kubb-check.yml]
   - - run: npx kubb generate --check
   + - run: npx kubb generate
   + - run: git add src/gen && git diff --cached --exit-code --stat
   ```

3. Remove `--force` and `--no-lockfile`. In code, remove `generate({ force, lockfile })`, `Kubb.isUpToDate()`, and `createLockfile`. Nothing replaces them.

- Kubb stops with exit code 2 on a removed flag.
- `--dry-run` no longer lists the files that would change. Run `kubb generate` and `git status`, or use the preview in Kubb Studio.

::accordion

:::accordion-item{label="Skip a run when nothing changed"}
Use the cache of a task runner such as Turborepo, but not for a run that reads a URL. Its inputs are:

- The spec and `kubb.config.ts`, and the files both refer to.
- The formatter and linter configs.
- The environment variables your config reads.
:::

:::accordion-item{label="Dev server reloads after a run"}
With `output.clean`, or a formatter, linter, or command that changes the files, every run rewrites them. A dev server that watches them may reload.
:::

::

## Security {#security}

Remove the `security` option. Kubb now reads the files and URLs a `$ref` names, with [two fixed limits](/docs/6.x/reference/security#refs):

- A spec at a URL reads no local file.
- A spec in a git repository reads only the files of that repository.

> [!WARNING]
> Without `security`, Kubb reads files and hosts that it refused in v5.

| `security` in v5                                         | In v6                                                                                           |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `read.allow`, `read.extensions`, `net.allow`, or `true`  | Nothing. For a git `input`, move a file from outside the repository into it.                    |
| `read.deny`, `net.deny`, `net.public: false`, or `false` | [Limit the process](/docs/6.x/how-to/recipes#security), with `node --permission` or a container |
| `net.proxy: true`                                        | `NODE_USE_ENV_PROXY=1`. Node.js then uses `HTTP_PROXY` and `HTTPS_PROXY`.                       |
| `net.transport`                                          | Nothing. Kubb calls the global `fetch`, which a script can replace.                             |

Once `security` was set, v5 also refused these. A self-hosted Studio runner refused them without `security` too:

- Secret files such as `.env`.
- By default, files outside the project and hosts that are not public.

To keep that, limit the process. If you do not trust every spec that a runner gets, [limit its container](https://github.com/kubb-labs/kubb/tree/main/docker/runner#limit-the-container). A `$ref` can still read a secret file inside the project.

`KUBB_REGISTRY` has no effect. `kubb init`, `add`, and `update` read the registry at `kubb.dev`.

::collapsible{name="security changes for adapters and scripts"}

`createKubb`, `parse`, `validate`, and `checkoutGitInput` get no `harness`. In an adapter:

- Read a file with `node:fs` and a URL with `fetch`.
- When a source of `type: 'path'` has a `root`, [refuse a local file outside it](/docs/6.x/reference/kit/adapters#adapter-members).

These exports have no replacement: `createHarness`, `Harness`, `defaultSecurity`, `nodeTransport`, `isPublicAddress`, `Security`, `SecurityRead`, `SecurityNet`, and `Transport`.

::

## Docker runner {#docker-runner}

> [!WARNING]
> The runner ignores three old variable names without an error. The permission is off until you rename the variable.

| Removed                        | Use instead                    |
| ------------------------------ | ------------------------------ |
| `KUBB_RUNNER_ALLOW_INSTALL`    | `KUBB_RUNNER_ALLOW_ADD`        |
| `KUBB_RUNNER_ALLOW_SAVE_INPUT` | `KUBB_RUNNER_ALLOW_INPUT_EDIT` |
| `KUBB_RUNNER_ALLOW_READ_AST`   | `KUBB_RUNNER_ALLOW_READ_INPUT` |

The runner also reads files and hosts it refused in v5. See [Security](#security).

## Build tool plugins {#build-tool-plugins}

The bundler imports of `unplugin-kubb` are removed. Use the same import from `kubb`, such as [`kubb/vite`](/docs/6.x/integrations/build-tools):

```diff
- import kubb from 'unplugin-kubb/vite'
+ import kubb from 'kubb/vite'
```

`kubb` also has the other eight: `astro`, `esbuild`, `farm`, `nuxt`, `rolldown`, `rollup`, `rspack`, and `webpack`.

- **Dev server.** The Vite plugin, the Nuxt module, and the Astro integration now generate when the dev server starts. v5 did that only in a build. Remove a `kubb generate` you ran before the dev server. When the generation fails, the server does not start.
- **Nuxt.** The module looks for `kubb.config.ts` from the root of the Nuxt app, not from the folder you run `nuxt` in. Move the config there, or set the [`cwd`](/docs/6.x/integrations/build-tools#options) option.
- **Oldest versions.** Rollup 3.1 and esbuild 0.13.
- **`generateModule` from `unplugin-kubb`** no longer takes `hooks`.

## Run a build from code {#run-a-build-from-code}

`generate()` is the one way to run a build, and it throws when the run fails:

```diff [generate.ts]
- const { files, diagnostics } = await createKubb(config).safeBuild()
- if (Diagnostics.hasError(diagnostics)) process.exitCode = 1
+ const { success, files } = await createKubb(config).generate({ throwOnError: false })
+ if (!success) process.exitCode = 1
```

| Removed                                         | Use instead                                                    |
| ----------------------------------------------- | -------------------------------------------------------------- |
| `kubb.build()`                                  | `kubb.generate()`                                              |
| `kubb.safeBuild()`                              | `kubb.generate({ throwOnError: false })`, then check `success` |
| `kubb.setup()`, `kubb.driver`, `kubb.dispose()` | Nothing. `generate()` does this.                               |
| `Driver` from `@kubb/core`                      | `createKubb(config).generate()`, also in a test                |
| The `BuildOutput` type                          | `GenerateResult`                                               |

`createKubb` also takes an array, which replaces the static `Kubb.generate`. It applies the [defaults](/docs/6.x/reference/configuration#defaults) to every config:

```diff [generate.ts]
- import { Kubb } from '@kubb/core'
+ import { createKubb } from 'kubb'

- for await (const { success } of Kubb.generate(configs, { signal, only: 0 })) {
+ for await (const { success } of createKubb(configs, { signal }).generate({ only: 0 })) {
    if (!success) process.exitCode = 1
  }
```

- `@kubb/core` exports `Kubb` as a type only. Replace `new Kubb(config)` with `createKubb(config)`.
- In v5, a failed `generate()` returned `success: false`. It now throws an `AggregateError` of `Diagnostics.Error` entries.
- Unlike `build()`, `generate()` also formats, lints, and runs `output.postGenerate`, unless `output.write` is `false`.
- `unplugin-kubb` no longer exports `applyDefaults`. Use `defineConfig` from `kubb/config`.
- `defineConfig` adds only the `adapter`. The config it returns no longer has `output.barrel`, `output.format`, and `output.lint` set to `false`, or a `plugins` list you did not write. Read `kubb.config` for the values Kubb uses.
- `input` and `document` in the result are `undefined` when there is no value. v5 used `null`.
- `safeBuild()` threw when Kubb refused a plugin, such as one that needs a newer Kubb. `generate({ throwOnError: false })` returns that in `diagnostics`.

::collapsible{name="other exports removed from @kubb/core"}

These have no replacement:

- `print`, also from `kubb/kit`. Join the strings yourself, such as `[first, second].join('\n')`. It no longer prints TypeScript compiler nodes either.
- `printSummary`, `logLevel`, `formatFileRow`, `kubbStorage`, `resolveKubbDir`, `findDeclarations`, and `createFileInliner`.
- `cacheStorage`, `resolveCacheDir`, `Lockfile`, `LockfileOptions`, and `LOCKFILE_NAME`.
- `Diagnostics.update()`, `Diagnostics.isUpdate()`, `UpdateDiagnostic`, and the code `KUBB_UPDATE_AVAILABLE`.
- The codes `KUBB_INVALID_TREE`, `KUBB_MOVED_TO_KIT`, and `KUBB_NO_CONTEXT`, which Kubb no longer reports.
- The payload types of the [removed hooks](#hooks), such as `KubbPluginEndContext`. An event has the type `KubbEvent`.

::

## Hooks {#hooks}

A build now sends [events](/docs/6.x/reference/kit/hooks#events), plain JSON objects you read with `for await`:

```diff [generate.ts]
  const kubb = createKubb(config)
- kubb.hooks.hook('kubb:plugin:end', ({ plugin, duration }) => console.log(plugin.name, duration))
+ const reporting = (async () => {
+   for await (const { type, data } of kubb.events) {
+     if (type === 'kubb:action:done' && data.kind === 'plugin') console.log(data.name, data.duration)
+   }
+ })().catch(console.error)
  await kubb.generate()
+ await reporting
```

The `data` of an event holds no objects, such as the `Config`. In the same loop, read the object that a v5 payload had from [`event.source`](/docs/6.x/reference/kit/hooks#event-source):

```diff [generate.ts]
- kubb.hooks.hook('kubb:generation:start', ({ config }) => console.log(config.root))
+ for await (const event of kubb.events) {
+   if (event.type === 'kubb:run:start') console.log(event.source?.root)
+ }
```

Three [listeners](/docs/6.x/reference/kit/hooks#hooks) are left, for code that acts before the build goes on. Add them with `kubb.on()`, which replaces `kubb.hooks.hook()`. Code that holds only a run calls `run.on()`. The others are now events.

```diff [generate.ts]
- kubb.hooks.hook('kubb:plugins:done', ({ files }) => console.log(files.length))
+ kubb.on('kubb:plugins:done', ({ files }) => console.log(files.length))
```

| v5 hook               | v6 hook               | Payload in v6                          |
| --------------------- | --------------------- | -------------------------------------- |
| `kubb:build:start`    | `kubb:plugins:start`  | `config` and `adapter`                 |
| `kubb:plugins:end`    | `kubb:plugins:done`   | `config` and `files`, before the write |
| `kubb:file:processed` | `kubb:file:processed` | `file`                                 |

- The title and counts of `kubb:build:start` are in the event `kubb:step:done` of step `parse`.
- In `kubb:file:processed`, read `file.text` for `source`. For `stored`, read the file on disk in `kubb:plugins:done`.
- A listener no longer adds files. Use a plugin's [`finalize`](/docs/6.x/reference/kit/plugins#finalize).

::accordion

:::accordion-item{label="The event for each v5 hook"}

| v5 hook                                                                | v6 event                                                           |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `kubb:lifecycle:start`, `kubb:generation:start`, `kubb:setup:start`    | `kubb:run:start`                                                   |
| `kubb:setup:end`                                                       | `kubb:step:done` of step `parse`                                   |
| `kubb:plugin:start`, `:end`                                            | `kubb:action:start`, `:done` of kind `plugin`                      |
| `kubb:files:processing:start`, `:update`, `:end`                       | `kubb:step:start`, `:progress`, `:done` of step `files`            |
| `kubb:build:end`                                                       | `kubb:step:done` of step `files`                                   |
| `kubb:format:*`, `kubb:lint:*`, `kubb:commands:*`                      | `kubb:step:start`, `:done` of step `format`, `lint`, or `commands` |
| `kubb:command:start`, `:line`, `:end`                                  | `kubb:action:start`, `:output`, `:done` of kind `command`          |
| `kubb:info`, `kubb:warn`                                               | `kubb:message` with a `level`. `message` holds the whole text.     |
| `kubb:success`                                                         | `kubb:action:done` with `status: 'success'`                        |
| `kubb:diagnostic`, `kubb:error`                                        | `kubb:diagnostic`                                                  |
| `kubb:generation:end`, `kubb:generation:summary`, `kubb:lifecycle:end` | `kubb:run:done`. The files are in the result of `generate()`.      |

:::

:::accordion-item{label="Hookable, and functions that took hooks"}

- `Hookable`, `KubbHooks`, `kubb.hooks`, and the `hooks` option of `createKubb`, `Kubb.generate`, `createBuild`, and `connectRunner` are removed. Use [`run.on()`](/docs/6.x/reference/kit/hooks#hooks).
- `Kubb.KubbHooksRegistry` is removed. A listener takes only the three names above.
- `KubbPluginsStartContext`, `KubbPluginsDoneContext`, and `KubbFileProcessedContext` are removed. Use `RunListenerPayloads` from `@kubb/core`, such as `RunListenerPayloads['kubb:plugins:done']`.
- `connectRunner()` and `serveRunner()` take `onRun`, called with each run before it starts.
- `Diagnostics.emit(run, diagnostic)`, `runCommand`, and `runOutputPasses` take a [`run`](/docs/6.x/reference/kit/hooks#create-run) in place of `hooks`.
- A successful `runCommand` returns `{ success: true }`, without `error: null`.
- The `processOutput` option of `generate()` is removed. Kubb always runs its own output passes.

:::

:::accordion-item{label="Changes in @kubb/studio"}

`connectRunner()` and `serveRunner()` return `{ events, closed }` in place of a promise. Read `events`, and await `closed`.

| v5                            | v6                                                                                                   |
| ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| `studio:command`              | `studio:request:done`, with `request` for `command`, `message` for `info`, and `status` for `failed` |
| `studio:warn`, `studio:error` | `studio:message` with a `level`                                                                      |
| `studio:reconnecting`         | `retryDelayMs` of `studio:disconnected`                                                              |
| `studio:connected`            | The same name, with `versions.studio` for `studioVersion`                                            |
| The `debug` option            | Nothing. An event has no error stack.                                                                |

- `studio:connected` no longer has `organization`, `managed`, and `challenge`.
- `renewRunnerToken` and the type `RenewedRunnerToken` are removed. Use `startTokenRefresher`, which renews the token before it expires.

:::

::

## Plugin authors {#plugin-authors}

Replace the [deprecated APIs](/docs/5.x/reference/deprecations) first. Then move everything a plugin does into `setup`, and a listener into [`finalize`](/docs/6.x/reference/kit/plugins#finalize):

```diff [plugin-example.ts]
- hooks: {
-   async 'kubb:plugins:end'({ files, upsertFile }) {
-     await upsertFile(createIndexFile(files))
-   },
- },
+ setup() {
+   return {
+     finalize: (files) => [createIndexFile(files)],
+   }
+ },
```

`ctx.addFile()`, `ctx.upsertFile()`, and `ctx.dispatch()` are removed. Return the files from a template's `render`, or from `finalize`.

> [!WARNING]
> Kubb ignores `enforce` on a plugin without an error, so the plugin order can change. Use [`dependencies`](/docs/6.x/reference/kit/extensions#dependencies), or the order in `plugins`.

These fail with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options):

- A plugin with a listener in `hooks`.
- A `setup` that returns anything but its [parts](/docs/6.x/reference/kit/plugins#plugin-parts) or nothing. v5 read another object as the options.
- A plugin or adapter object without `meta: { name }`. A `name` on its own is not enough.

Kubb v6 ignores `provides` and `requires` in [`kubb-extension.json`](/docs/6.x/reference/kit/manifest). Put a plugin that must be in the config in `dependencies`.

In the same file, Kubb v6 also ignores `media`, which is gone from the `meta` of an extension too, and `compatibility` takes only semver ranges. A value such as `latest` makes the manifest invalid.

::accordion

:::accordion-item{label="Replacements for the removed APIs"}

| Removed                                                      | Use instead                                                                                                                                                  |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `kubb:plugin:setup`, `kubb:plugin:visit:start`               | `setup`                                                                                                                                                      |
| `kubb:plugin:visit:schema`, `kubb:plugin:visit:operation`    | A [template](/docs/6.x/reference/kit/templates) with `kind: 'Schema'` or `kind: 'Operation'`                                                                 |
| `kubb:plugin:visit:end`                                      | A template with `kind: 'Operations'`, or `finalize`                                                                                                          |
| `kubb:generate:*`                                            | A template of that kind                                                                                                                                      |
| `ctx.setOptions(options)`, `ctx.injectFile(file)`            | `options` and `files: [file]` in what `setup` returns                                                                                                        |
| `getPlugin` in the `kubb:build:start` payload                | `ctx.getPlugin(name)`                                                                                                                                        |
| `ctx.hooks`                                                  | `Diagnostics.warn()`, `Diagnostics.info()`, and `Diagnostics.error()`                                                                                        |
| `ctx.plugins`                                                | `ctx.getPlugin(name)`. `ctx.config.plugins` lists the plugins as configured, so look each up with `ctx.getPlugin(plugin.meta.name)` for its resolved options |
| `ctx.error(message)`                                         | `Diagnostics.error(message)`, or throw a `Diagnostics.Error` to stop the plugin                                                                              |
| `ctx.info(message)`                                          | `Diagnostics.info(message)`                                                                                                                                  |
| `ctx.warn(message)`                                          | `Diagnostics.warn(message)`                                                                                                                                  |
| `this` in `setup`, `render`, and the printer factory         | [`ctx`](/docs/6.x/reference/kit/context). v5 shows no warning, so search for `this.`                                                                         |
| `useKubb`, `useConfig`, `useOptions`                         | `ctx`                                                                                                                                                        |
| A resolver another plugin kept in `ctx.memo`                 | `ctx.getResolver(name)`                                                                                                                                      |
| The types `PluginVisitContext` and `PluginVisitHooks`        | `TemplateContext`, or `FinalizeContext` in `finalize`                                                                                                        |
| The type `KitSetupContext`                                   | `KubbPluginSetupContext`                                                                                                                                     |
| The type `KitVisitContext`                                   | `TemplateContext`, or `FinalizeContext` in `finalize`                                                                                                        |
| `provides` in `setup`, and `Kubb.ProvideRegistry`            | `ctx.from(name)` or `ctx.getResolver(name)` with a plugin name, such as `'plugin-ts'`. Kubb ignores a `provides` that stays for v5.                          |
| The type `ExtensionManifestCapability`                       | Nothing. Kubb ignores `provides` and `requires` in the manifest.                                                                                             |
| The paths of `@kubb/ast`, such as `@kubb/ast/http`           | The same name on `ast` from `kubb/kit`, such as `ast.http`                                                                                                   |
| A value import from `@kubb/ast`, such as `factory`           | The same name on `ast` from `kubb/kit`, such as `ast.factory`                                                                                                |
| `isAggregation` in a `banner` or `footer` function           | Nothing. It was always `false`.                                                                                                                              |
| `<Jsx>`, `createJsx`, and the type `JsxNode`                 | The same string as plain text in `Function`, `Code`, or `Raw`, or `createText`                                                                               |
| `text.dedent`                                                | Nothing. Kubb removes common leading whitespace when it prints a file                                                                                        |
| `createRenamer`, `Renamer`, and its types                    | Your own code. Keep a `Set` of the names you used                                                                                                            |
| `memo.create()`, also with `weak` or `max`                   | `new Map()`, or `new WeakMap()` for `weak: true`. Nothing replaces `max`, so clear the `Map` yourself                                                        |
| `ctx.memo.get('kubb:sharedSchemas')`                         | Nothing. Kubb no longer keeps the shared schemas there                                                                                                       |
| `print(a, b)`                                                | `[a, b].join('\n')`                                                                                                                                          |
| `isExtensionManifest` and `manifestProblems` from `kubb/kit` | The same functions from `@kubb/core`                                                                                                                         |
| `DiagnosticError` from `@kubb/core`                          | `Diagnostics.Error`, the same class. As a type, `InstanceType<typeof Diagnostics.Error>`                                                                     |

:::

:::accordion-item{label="Values that are undefined, not null"}

v6 uses `undefined` for a value that is not there. TypeScript finds most places, but not a check in JavaScript:

```diff
- if (ctx.from().options(node) === null) return
+ if (!ctx.from().options(node)) return
```

| From                                               | Now `undefined`                                                                  |
| -------------------------------------------------- | -------------------------------------------------------------------------------- |
| `resolver.default`                                 | The result of `options()`, `banner()`, and `footer()`                            |
| `ctx.from()`                                       | The result of `options()`, and `import` of a name                                |
| `ctx.file()`                                       | `banner` and `footer`                                                            |
| `ctx.options` and the type `ResolvedPluginOptions` | `group`                                                                          |
| `ast`                                              | The result of `ast.schema.narrow()` and `ast.ref.getName()`                      |
| A node                                             | `name` of a schema, `baseURL` of the `InputMeta`, and `keysToOmit` of a content  |
| `kubb/kit`                                         | The result of `childName()`                                                      |
| `Refs` from `@kubb/schema-json`                    | The result of `resolve()`, `resolveNode()`, `resolveMergedNode()`, and `deref()` |

- Do not pass `null` for a value that is not there to these functions, to `ast.factory`, or to a prop of `File`, `Code`, `Const`, `Function`, and `Type`. Write `value ?? undefined`. A `default: null` on a schema stays `null`.
- An adapter leaves `document` out of its `parse` result, and does not return `null`.
- A printer still returns `null` for a schema it does not print.

:::

:::accordion-item{label="Changes in ctx and the AST"}

- In `finalize`, `ctx.adapter` can be `undefined`, since a config can have no adapter.
- `ctx.printer` can be `undefined`, so check it before you use it.
- `resolver.default.file()` ignores the `file.baseName` and `file.path` of the resolver, **without an error**. For a file that follows them, call `resolver.file()`.
- `assertPluginOption`, `assertValidConfig`, `assertTree`, and `snapshotTree` from `kubb/kit` are removed. To refuse an option value, throw a `Diagnostics.Error` with the code `KUBB_INVALID_PLUGIN_OPTIONS`.
- Every `OperationNode` has a `method` and a `path`, so `ast.http.isOperation(node)` is always `true`.
- In JSX, `<kubb-file>` no longer takes `id`, and `<kubb-jsx>` is removed. `key` on an element still works, but the types of the component props do not list it.
- `JSON.stringify` leaves out the schema a ref points at. Read it with `ast.ref.getTarget(node)`.

:::

:::accordion-item{label="Plugins built on @kubb/core without kubb/kit"}

- `defineExtension` from `@kubb/core` takes the same `setup` as the one from `kubb/kit`. Return the [parts](/docs/6.x/reference/kit/plugins#plugin-parts) from `setup`. Any other key fails.
- `visitor` is no longer a part. Move `visitor.visit` to [templates](/docs/6.x/reference/kit/templates) with `kind: 'Schema'` or `kind: 'Operation'`, and `visitor.end` to a template with `kind: 'Operations'`.
- A template of such a plugin returns `FileNode`s. To return JSX, define the plugin with `kubb/kit`, or set `renderer` on the definition.
- `@kubb/core` exports `Resolver`, `createResolver`, `PluginParts`, `Template`, and `TemplateContext`. `kubb/kit` exports them too.
- The types `PluginSetupResult`, `PluginVisitor`, `PluginVisitNode`, and `PluginVisitContext` are removed. Use `PluginParts`, `Template`, `TemplateNode['Schema'] | TemplateNode['Operation']`, and `TemplateContext`.

:::

::

### Support v5 and v6 {#support-v5-and-v6}

One release can run on both versions. Every replacement works from v5.45, except:

- `finalize`, from v5.45.3.
- `Diagnostics.warn()`, `.info()`, `.error()`, and a `Diagnostics.Error` with only a message, from v5.46.0.

1. List `kubb` as a peer dependency, with the same range in `kubb-extension.json`.
2. Import from `kubb/kit` and `kubb/jsx`, and keep `@kubb/kit` and `@kubb/ast` out of `dependencies`. A plugin that brings its own `@kubb/kit` runs v5 code inside a v6 build.
3. Run your tests against both versions in CI.

```json [package.json]
{
  "engines": { "node": ">=22.22" },
  "peerDependencies": { "kubb": "^5.45.0 || ^6.0.0-0" }
}
```

```json [kubb-extension.json]
{ "compatibility": { "kubb": "^5.45.0 || ^6.0.0-0", "node": ">=22.22" } }
```

- `^6.0.0` leaves out the prereleases, so write `^6.0.0-0`. It accepts every v6 prerelease and release.
- When `setup` returns only `files`, also return `options: {}`. v5 and the first v6 betas need it.
- With `finalize`, write `^5.45.3 || ^6.0.0-beta.1`. `6.0.0-beta.0` does not have it.
- With `Diagnostics.warn()` and the others, write `^5.46.0 || ^6.0.0-beta.4`. `6.0.0-beta.3` does not have them.
- For a value that is [`null` in v5 and `undefined` in v6](#plugin-authors), check `value == null` or `!value`, not `value === null`.
- Define the plugin with `kubb/kit`, and return `options`, `files`, and `templates` from `setup`. With `@kubb/core` alone, v5 needs `ctx.setOptions`, which v6 removes.
- Keep the `ast.http.isOperation(node)` check, since a v5 operation can lack a `method`.
