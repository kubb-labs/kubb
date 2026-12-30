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

What v6 changes:

| Change                        | Who has to act                                                               |
| ----------------------------- | ---------------------------------------------------------------------------- |
| Node.js 24.11 or later, or 26 | Every project, also in CI and Docker                                         |
| ESM only, no `.cjs` builds    | Tools that load a `.cjs` file of a Kubb package by its path                  |
| Parsers removed               | Configs that set `parsers` or use `@kubb/parser-ts`                          |
| Storage removed               | Configs and tests that set `storage`                                         |
| `kubb-lock.json` removed      | Projects that commit it, and CI jobs that run `kubb generate --check`        |
| `security` option removed     | Configs that set `security`, Studio runners, and adapters that use `harness` |
| One way to run from code      | Scripts and tests that call `createKubb`                                     |
| Events replace most hooks     | Scripts that call `kubb.hooks.hook()`, and tools built on `@kubb/studio`     |
| Deprecated v5 APIs removed    | Plugins, adapters, and configs with custom code                              |

A `kubb.config.ts` without `parsers`, `storage`, `security`, or custom code needs no change, and the generated code stays the same. With `output.defaultBanner: 'full'`, the top of each file says `Version:` instead of `OpenAPI spec version:`.

> [!IMPORTANT]
> v6 is in beta. npm serves it under the `beta` tag, and `npm install kubb` still installs v5.

::steps{level="2"}

## Update Node.js {#update-node}

Use Node.js 24.11 or later, or 26, on your machine, in CI, and in Docker images. Node.js 22, 23, and 25 do not work.

```diff [.github/workflows/ci.yml]
  - uses: actions/setup-node@v5
    with:
-     node-version: 22
+     node-version: 24
```

## Clear the deprecations on v5 {#clear-the-deprecations}

Update to the latest v5 and run `kubb generate`. Fix every [`KUBB_DEPRECATED`](/docs/5.x/reference/diagnostics#kubb-deprecated) warning that names an extension, since v6 no longer runs that code.

[Deprecations](/docs/5.x/reference/deprecations) lists each removed API with its replacement. All replacements work in v5, so you can finish this step before you upgrade.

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

The same release of an official plugin runs on v5 and v6, so update every plugin you use to `@latest`, such as `@kubb/plugin-zod`. Packages released together with `kubb` need `@beta`, such as `unplugin-kubb` and `@kubb/plugin-barrel`. A community plugin must support v6: check its page in the [extension registry](/extensions).

Two setups need extra packages, in the same version as `kubb`:

- **Yarn Plug'n'Play:** add `@kubb/ast`, `@kubb/kit`, and `@kubb/renderer-jsx`.
- **A pnpm monorepo that has both v5 and v6:** add `@kubb/kit` and `@kubb/renderer-jsx` to each package that uses Kubb. Without them, the v5 packages generate no files.

## Verify the upgrade {#verify-the-upgrade}

Run `kubb generate`, then `git status`. It lists each file v6 writes differently than v5 did.

::

## ESM only {#esm-only}

Each package has only an ESM build. `import` works as before, and Node.js 24 also loads it with `require('kubb')`. Loading a file by path does not work anymore, such as `kubb/dist/index.cjs`.

`kubb.config.cts` and `kubb.config.cjs` still work.

## Parsers {#parsers}

Kubb prints `.ts`, `.js`, `.tsx`, and `.jsx` files itself, and writes any other file as its sources. Uninstall `@kubb/parser-ts` and remove `parsers` from the config, since v6 ignores it. Move the `extension` option to [`output.extension`](/docs/6.x/reference/configuration#outputextension):

```diff [kubb.config.ts]
- import { parserTs } from '@kubb/parser-ts'
- output: { path: './src/gen' },
- parsers: [parserTs({ extension: { '.ts': '.js' } })],
+ output: { path: './src/gen', extension: { '.ts': '.js' } },
```

- A custom parser has no replacement, and `defineExtension` no longer takes `kind: 'parser'`.
- In a test, replace `parserTs().parse(file)` with `createFilePrinter().print(file)` from `@kubb/core`.
- In a [`printer`](/docs/6.x/how-to/customize) handler, return a string instead of a TypeScript compiler node.

## Storage {#storage}

Kubb writes the generated files to disk itself, so the `storage` option is gone. TypeScript flags it in a config, and v6 ignores it at run time. Remove `storage: fsStorage()`, which was the default.

Replace `memoryStorage()` with [`output.write: false`](/docs/6.x/reference/configuration#outputwrite). Kubb then writes nothing to the project, and each file in the result holds its printed source as `text`:

```diff [plugin.test.ts]
- import { memoryStorage } from 'kubb/kit'
- const { files, storage } = await createKubb({ input, output: { path: './gen' }, storage: memoryStorage() }).build()
- const source = await storage.readItem(files[0]!.path)
+ const { files } = await createKubb({ input, output: { path: './gen', write: false } }).generate()
+ const source = files[0]?.text
```

| Removed                                                                | Use instead                                             |
| ---------------------------------------------------------------------- | ------------------------------------------------------- |
| `storage` in the config, `fsStorage()`                                 | Nothing. Kubb writes to disk.                           |
| `memoryStorage()`                                                      | `output.write: false`, then `file.text`                 |
| `defineStorage` and the `Storage` type                                 | A script that sends each `file.text` where it has to go |
| `storage` in the result of `build()` and `safeBuild()`, `kubb.storage` | `files` in the result of `generate()`                   |
| `storage` in the `kubb:generation:end` payload                         | `files` in the result of `generate()`                   |
| `cacheStorage` and `resolveCacheDir` from `@kubb/core`                 | Nothing. Only Studio used them.                         |

- A custom backend, such as one that uploads to S3, has no replacement in the config. Run the build from a script with `output.write: false`, and upload each file:

  ```typescript [generate.ts]
  import { createKubb } from 'kubb'
  import config from './kubb.config.ts'

  const { files } = await createKubb({ ...config, output: { ...config.output, write: false } }).generate()

  for (const file of files) {
    if (file.text) await upload(file.path, file.text)
  }
  ```

- With `output.write: false`, Kubb writes nothing to the project: no `output.clean` and no formatter, linter, or `output.postGenerate`. Kubb still fetches a git input into a temporary folder.

## Lockfile and `--check` {#lockfile}

Kubb no longer reads or writes `kubb-lock.json`. Every `kubb generate` generates, formats, and lints. The flags that needed the file are gone, and Kubb stops with exit code 2 when you pass one.

1. Delete `kubb-lock.json`, also from `.gitattributes`.
2. In CI, replace `kubb generate --check` with a run and a git diff:

   ```diff [.github/workflows/kubb-check.yml]
   - - run: npx kubb generate --check
   + - run: npx kubb generate
   + - run: git add src/gen && git diff --cached --exit-code --stat
   ```

3. Remove the other flags and options:

   | Removed                                                          | Use instead     |
   | ---------------------------------------------------------------- | --------------- |
   | `kubb generate --force` and `--no-lockfile`                      | `kubb generate` |
   | `generate({ force })` and `generate({ lockfile })`               | `generate()`    |
   | `Kubb.isUpToDate()`                                              | Nothing         |
   | `createLockfile`, `Lockfile`, `LockfileOptions`, `LOCKFILE_NAME` | Nothing         |

- `kubb generate --dry-run` builds in memory, as with `output.write: false`, and no longer lists the files that would change. To see them, run `kubb generate` and `git status`, or use the preview in Kubb Studio.
- With `output.format`, `output.lint`, or `output.postGenerate`, every run now rewrites the generated files, also when the result is the same. A dev server that watches them may reload.
- To skip a run when nothing changed, use the cache of your task runner, such as Turborepo or Nx. List everything a run reads as its inputs: the spec and the files it refers to, `kubb.config.ts` and the files it imports, and the config of your formatter and linter. Do not cache a run that reads a URL.

## Security {#security}

The `security` option is gone, and so are the rules a Kubb Studio runner applied to a spec. Kubb now reads the files and URLs a `$ref` names, with [two fixed limits](/docs/6.x/reference/security#refs): a spec at a URL reads no local file, and a spec in a git repository reads only the files of that repository.

Remove `security` from the config:

```diff [kubb.config.ts]
  import { defineConfig } from 'kubb/config'

  export default defineConfig({
    input: './openapi.yaml',
-   security: { read: { allow: ['../shared-schemas'] }, net: { deny: ['*.example.org'] } },
  })
```

> [!WARNING]
> v6 ignores a `security` option that is still in the config, without an error. A file or host it refused in v5 is then read. TypeScript reports the option in a `kubb.config.ts`.

What to do instead depends on what the option did for you:

| `security` in v5                                         | In v6                                                                                            |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `read.allow`, `read.extensions`, `net.allow`, or `true`  | Nothing. For a git `input`, move a file from outside the repository into it.                     |
| `read.deny`, `net.deny`, `net.public: false`, or `false` | [Limit the process](/docs/6.x/how-to/recipes#security), with `node --permission` or a container. |
| `net.proxy: true`                                        | Set `NODE_USE_ENV_PROXY=1` when you run Kubb. Node.js then uses `HTTP_PROXY` and `HTTPS_PROXY`.  |
| `net.transport`                                          | Nothing. Kubb calls the global `fetch`, so a script can replace that.                            |

Once `security` was set, v5 also refused secret files such as `.env`, and by default files outside the project and hosts that are not public. To keep that, [limit the process](/docs/6.x/how-to/recipes#security).

`KUBB_REGISTRY` has no effect in v6. `kubb init`, `add`, and `update` read the registry at `kubb.dev`.

### Self-hosted Studio runners {#security-runner}

In v5, a generation on a runner refused secret files such as `.env`, files outside the project, and hosts that are not public, also without `security`. In v6 it reads what `kubb generate` reads. If you do not trust every spec it generates from, [limit its container](https://github.com/kubb-labs/kubb/tree/main/docker/runner#limit-the-container).

### Adapters and scripts {#security-harness}

These exports of `@kubb/core` and `kubb/kit` are removed, with nothing in their place:

- `createHarness()` and the `Harness` class
- `defaultSecurity`, `nodeTransport`, and `isPublicAddress`
- The types `Security`, `SecurityRead`, `SecurityNet`, and `Transport`

`createKubb` takes no `harness`, and an adapter's `parse` and `validate` get none. In an adapter, read a file with `node:fs` and a URL with `fetch`. When a source of `type: 'path'` has a `root`, [refuse a local file outside it](/docs/6.x/reference/kit/adapters#adapter-members).

## Run a build from code {#run-a-build-from-code}

`generate()` is the one way to run a build from code, and it throws when the run fails:

| Removed                                         | Use instead                                                    |
| ----------------------------------------------- | -------------------------------------------------------------- |
| `kubb.build()`                                  | `kubb.generate()`                                              |
| `kubb.safeBuild()`                              | `kubb.generate({ throwOnError: false })`, then check `success` |
| `kubb.setup()`, `kubb.driver`, `kubb.dispose()` | Nothing. `generate()` sets up the build and releases it.       |
| `Driver` from `@kubb/core`                      | `createKubb(config).generate()`, also in a test                |
| The `BuildOutput` type                          | `GenerateResult`                                               |

```diff [generate.ts]
- const { files, diagnostics } = await createKubb(config).safeBuild()
- if (Diagnostics.hasError(diagnostics)) process.exitCode = 1
+ const { success, files } = await createKubb(config).generate({ throwOnError: false })
+ if (!success) process.exitCode = 1
```

- In v5, `generate()` returned `success: false` for a failed run. It now throws an `AggregateError` of `Diagnostics.Error` entries, unless you pass `throwOnError: false`.
- Unlike `build()` and `safeBuild()`, `generate()` runs `output.format`, `output.lint`, and `output.postGenerate`, unless `output.write` is `false`.
- A setup failure, such as a plugin that needs a newer Kubb, is now an error diagnostic of the run, like any other.
- `@kubb/core` no longer exports `printSummary`, `logLevel`, `formatFileRow`, `kubbStorage`, `resolveKubbDir`, `findDeclarations`, and `createFileInliner`. Only Kubb's own CLI, Studio, and `unplugin-kubb` used them.
- `Diagnostics.update()`, `Diagnostics.isUpdate()`, the `UpdateDiagnostic` type, and the code `KUBB_UPDATE_AVAILABLE` are removed. The CLI prints the update notice itself.
- [`Kubb.generate(configs)`](/docs/6.x/reference/kit/engine#kubb-generate) still yields one result per config and does not throw for a failed config.

## Hooks {#hooks}

A build now reports what it does as [events](/docs/6.x/reference/kit/hooks#events), plain JSON objects you read with `for await`. Three [hooks](/docs/6.x/reference/kit/hooks#hooks) are left, for code that has to act before the build goes on:

```diff [generate.ts]
- const kubb = createKubb(config)
- kubb.hooks.hook('kubb:plugin:end', ({ plugin, duration }) => console.log(plugin.name, duration))
- await kubb.generate()
+ import { Kubb } from '@kubb/core'
+ import { defineConfig } from 'kubb/config'
+
+ const run = Kubb.generate([defineConfig(config)])
+ const reporting = (async () => {
+   for await (const { type, data } of run.events) {
+     if (type === 'kubb:action:done' && data.kind === 'plugin') console.log(data.name, data.duration)
+   }
+ })().catch(console.error)
+ for await (const { success } of run) if (!success) process.exitCode = 1
+ await reporting
```

| v5 hook                                                                | In v6                                                                                               |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `kubb:file:processed`                                                  | The same hook, with only `file`                                                                     |
| `kubb:build:start`                                                     | The hook `kubb:plugins:start`                                                                       |
| `kubb:plugins:end`                                                     | The hook `kubb:plugins:done`                                                                        |
| `kubb:lifecycle:start`, `kubb:generation:start`, `kubb:setup:start`    | The event `kubb:run:start`                                                                          |
| `kubb:setup:end`                                                       | The event `kubb:step:done` with `step: 'parse'`                                                     |
| `kubb:plugin:start`, `kubb:plugin:end`                                 | The events `kubb:action:start` and `kubb:action:done` with `kind: 'plugin'`                         |
| `kubb:files:processing:start`, `:update`, and `:end`                   | The events `kubb:step:start`, `kubb:step:progress`, and `kubb:step:done` with `step: 'files'`       |
| `kubb:build:end`                                                       | The event `kubb:step:done` with `step: 'files'`                                                     |
| `kubb:format:*`, `kubb:lint:*`, `kubb:commands:*`                      | The events `kubb:step:start` and `kubb:step:done` with `step: 'format'`, `'lint'`, or `'commands'`  |
| `kubb:command:start`, `:line`, and `:end`                              | The events `kubb:action:start`, `kubb:action:output`, and `kubb:action:done` with `kind: 'command'` |
| `kubb:info`, `kubb:warn`                                               | The event `kubb:message` with a `level`                                                             |
| `kubb:success`                                                         | The event `kubb:action:done` with `status: 'success'`                                               |
| `kubb:diagnostic`, `kubb:error`                                        | The event `kubb:diagnostic`                                                                         |
| `kubb:generation:end`, `kubb:generation:summary`, `kubb:lifecycle:end` | The event `kubb:run:done`, and the files in the result of `generate()`                              |

- A listener reads the build and no longer adds to it. The payloads lost `upsertFile` and `getPlugin`, so add a file from a plugin's [`finalize`](/docs/6.x/reference/kit/plugins#finalize).
- `kubb:file:processed` passes only `file`. Read `file.text` in place of `source`. To compare with the old content, which was in `stored`, read the files in `kubb:plugins:done`, which runs before the write.
- `kubb:plugins:start` passes only `config` and `adapter`. The title and the counts of the spec are in the event `kubb:step:done` with `step: 'parse'`.
- `kubb:message` has no `info`: its `message` holds the whole text.
- `Hookable` no longer has `addHooks`, `listenerCount`, `removeHook`, and `removeAllHooks`. `hook()` still returns the function that removes its listener.
- `Diagnostics.emit` takes the run in place of the hooks: `Diagnostics.emit(run, diagnostic)`, with a run from [`createRun`](/docs/6.x/reference/kit/hooks#create-run). `runCommand` and `runOutputPasses` take `run` in place of `hooks` too, and so does a `processOutput` of your own.
- `connectRunner()` and `serveRunner()` from `@kubb/studio` return `{ events, closed }` in place of a promise, so await `closed`. `studio:command` is now the event `studio:request:done`, with `request` in place of `command`, `message` in place of `info`, and a `status` in place of `failed`, and `studio:warn` and `studio:error` are the event `studio:message` with a `level`. `studio:reconnecting` is part of `studio:disconnected`, which has a `retryDelayMs` when Kubb connects again. The `debug` option is removed: an event has no error stack.

## Docker runner {#docker-runner}

The runner ignores the old names of three variables, so the permission stays off until you rename it:

| Removed                        | Use instead                    |
| ------------------------------ | ------------------------------ |
| `KUBB_RUNNER_ALLOW_INSTALL`    | `KUBB_RUNNER_ALLOW_ADD`        |
| `KUBB_RUNNER_ALLOW_SAVE_INPUT` | `KUBB_RUNNER_ALLOW_INPUT_EDIT` |
| `KUBB_RUNNER_ALLOW_READ_AST`   | `KUBB_RUNNER_ALLOW_READ_INPUT` |

## Plugin authors {#plugin-authors}

Replace the [deprecated APIs](/docs/5.x/reference/deprecations) first. These changes come on top:

- `setup` returns its [parts](/docs/6.x/reference/kit/plugins#plugin-parts) or nothing. Kubb fails with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options) for any other object, where v5 read it as the options.
- `this` no longer holds the build in `setup`, a template's `render`, and the printer factory. v5 shows no warning for it, so search your plugin for `this.` and read [`ctx`](/docs/6.x/reference/kit/context) instead.
- `ctx.printer` has the type `Printer | undefined`, so check it before you use it.
- Every `OperationNode` has a `method` and a `path`, so `ast.http.isOperation(node)` is always `true`.
- `JSON.stringify` leaves out the schema a ref points at. Read it with `ast.ref.getTarget(node)`.
- `@kubb/core` no longer exports `useKubb`, `useConfig`, `useOptions`, and the other functions that find the running plugin. Read the build from [`ctx`](/docs/6.x/reference/kit/context).
- `@kubb/ast` has one entry point. Replace an import from a path such as `@kubb/ast/http` with `ast.http` from `kubb/kit`.
- `kubb/kit` no longer exports the types `PluginVisitContext` and `PluginVisitHooks`. Type `ctx` as `KitVisitContext`, which also has `getResolver`.
- `setup` is the one place a plugin registers what it does. The second way to do each step is removed:

  | Removed                                                                | Use instead                                                                                  |
  | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
  | The `kubb:plugin:setup` hook                                           | `setup`                                                                                      |
  | `ctx.setOptions(options)` in `setup`                                   | `options` in what `setup` returns                                                            |
  | `ctx.injectFile(file)` in `setup`                                      | `files: [file]` in what `setup` returns                                                      |
  | The hooks `kubb:plugin:visit:schema` and `kubb:plugin:visit:operation` | A [template](/docs/6.x/reference/kit/templates) with `kind: 'Schema'` or `kind: 'Operation'` |
  | The hook `kubb:plugin:visit:end`                                       | A template with `kind: 'Operations'`, or `finalize`                                          |
  | The hook `kubb:plugin:visit:start`                                     | `setup`                                                                                      |
  | A resolver another plugin kept in `ctx.memo`                           | `ctx.getResolver(name)`                                                                      |

- A plugin no longer listens to hooks. Kubb fails with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options) for a plugin that has a listener in `hooks`:

  | Removed                                         | Use instead                                                                                  |
  | ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
  | `hooks` on a plugin, such as `kubb:plugins:end` | [`finalize`](/docs/6.x/reference/kit/plugins#finalize) in what `setup` returns               |
  | `upsertFile` in a hook payload                  | The files `finalize` returns                                                                 |
  | `getPlugin` in the `kubb:build:start` payload   | `ctx.getPlugin(name)`, or `ctx.plugins` for all of them                                      |
  | `ctx.hooks`                                     | `ctx.info()`, `ctx.warn()`, and `ctx.error()` to report                                      |
  | The `kubb:generate:*` hooks                     | A [template](/docs/6.x/reference/kit/templates) of that kind                                 |
  | `enforce: 'pre' \| 'post'` on a plugin          | [`dependencies`](/docs/6.x/reference/kit/extensions#dependencies), or the order in `plugins` |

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

  Kubb 5 has `finalize` from v5.45.3, so one release can still [support v5 and v6](#support-v5-and-v6).

- A plugin defined with `defineExtension` from `@kubb/core`, without `kubb/kit`, returns `{ options, files, visitor, finalize }` from `setup`. Kubb calls `visitor.start(ctx)`, then `visitor.visit(node, ctx)` for every schema and operation, then `visitor.end(ctx)`. Any other key fails with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options).
- A plugin or adapter object you write by hand needs `meta: { name }`. A `name` on its own fails with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options). `defineExtension` already requires `meta`.

### Support v5 and v6 {#support-v5-and-v6}

One release of a plugin can run on both versions, since every replacement works from v5.45, and `finalize` from v5.45.3:

1. List `kubb` as a peer dependency, and do not list `@kubb/kit` or `@kubb/ast` as a dependency. A plugin that brings its own `@kubb/kit` runs v5 code inside a v6 build.
2. Import from `kubb/kit` and `kubb/jsx`, so the plugin uses the version the project installs.
3. Set the same range in `kubb-extension.json`.

```json [package.json]
{
  "engines": { "node": ">=22.22" },
  "peerDependencies": { "kubb": "^5.45.0 || ^6.0.0-beta.0" }
}
```

```json [kubb-extension.json]
{ "compatibility": { "kubb": "^5.45.0 || ^6.0.0-beta.0", "node": ">=22.22" } }
```

- Write `^6.0.0-beta.0`, since `^6.0.0` leaves out the betas.
- Write `^5.45.3 || ^6.0.0-beta.1` for a plugin with `finalize`, which `6.0.0-beta.0` does not have.
- Return `options`, `files` and `templates` from `setup`, since both versions read them. A plugin written against `@kubb/core` alone needs `ctx.setOptions` on v5, which v6 removes, so define it with `kubb/kit` to support both.
- Keep the `ast.http.isOperation(node)` check, since a v5 operation can lack a `method`.
- Run your tests against both versions in CI.
