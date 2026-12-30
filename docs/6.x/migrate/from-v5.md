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

Every project needs [Node.js 24.11 or later, but not 25](#update-node). Look for what else you use:

| You use                                         | In v6                                   | Read                                            |
| ----------------------------------------------- | --------------------------------------- | ----------------------------------------------- |
| The path of a `.cjs` file in a Kubb package     | Fails                                   | [ESM only](#esm-only)                           |
| `parsers` or `@kubb/parser-ts`                  | **No error**, ignored                   | [Parsers](#parsers)                             |
| `storage`                                       | Fails, **no error** for your own object | [Storage](#storage)                             |
| `kubb-lock.json`, `--check`, `--force`          | The flags fail                          | [Lockfile](#lockfile)                           |
| `security` or `KUBB_REGISTRY`                   | **No error**, ignored                   | [Security](#security)                           |
| `createKubb` in a script or test                | `build()` and `safeBuild()` fail        | [Run a build from code](#run-a-build-from-code) |
| `kubb.hooks.hook()` or `@kubb/studio`           | **No error**, most hooks never run      | [Hooks](#hooks)                                 |
| The Docker runner                               | **No error**, old variables ignored     | [Docker runner](#docker-runner)                 |
| Your own plugin, adapter, or code in the config | Removed APIs fail                       | [Plugin authors](#plugin-authors)               |

None of these? Your config needs no change, and the generated code stays the same. Only the banner of `output.defaultBanner: 'full'` says `Version:` instead of `OpenAPI spec version:`.

> [!IMPORTANT]
> v6 is in beta. npm serves it under the `beta` tag, and `npm install kubb` still installs v5.

::steps{level="2"}

## Update Node.js {#update-node}

Use Node.js 24.11 or later, but not 25, on your machine, in CI, and in Docker images. Kubb stops with an error on any other version, such as 22 or 25.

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

Install the beta of `kubb` and of each plugin:

::code-group{sync="package-manager"}

```shell [pnpm]
pnpm add -D kubb@beta @kubb/adapter-oas@beta @kubb/plugin-ts@beta
```

```shell [npm]
npm install --save-dev kubb@beta @kubb/adapter-oas@beta @kubb/plugin-ts@beta
```

```shell [yarn]
yarn add -D kubb@beta @kubb/adapter-oas@beta @kubb/plugin-ts@beta
```

```shell [bun]
bun add -d kubb@beta @kubb/adapter-oas@beta @kubb/plugin-ts@beta
```

::

List every other Kubb package you use with `@beta` too, such as `@kubb/plugin-zod` and `unplugin-kubb`. The `latest` plugins support only v5. A community plugin must support v6: check its page in the [extension registry](/extensions).

## Verify the upgrade {#verify-the-upgrade}

Run `kubb generate`, then `git status`. It lists each file v6 writes differently than v5 did.

::

## ESM only {#esm-only}

- `import`, `require('kubb')`, `kubb.config.cts`, and `kubb.config.cjs` still work.
- Kubb's own packages have no `.cjs` files. Replace a path such as `node_modules/kubb/dist/index.cjs` with `kubb`.

## Parsers {#parsers}

Kubb prints `.ts`, `.js`, `.tsx`, and `.jsx` files itself, and writes any other file as its sources. Uninstall `@kubb/parser-ts`, and move `extension` to [`output.extension`](/docs/6.x/reference/configuration#outputextension):

```diff [kubb.config.ts]
- import { parserTs } from '@kubb/parser-ts'
- output: { path: './src/gen' },
- parsers: [parserTs({ extension: { '.ts': '.js' } })],
+ output: { path: './src/gen', extension: { '.ts': '.js' } },
```

> [!WARNING]
> Kubb ignores `parsers` without an error, so the generated imports lose an extension such as `.js`. Only TypeScript reports the option.

- A custom parser has no replacement, and `defineExtension` no longer takes `kind: 'parser'`.
- In a test, replace `parserTs().parse(file)` with `createFilePrinter().print(file)` from `@kubb/core`.
- In a [`printer`](/docs/6.x/how-to/customize) handler, return a string instead of a TypeScript compiler node.

## Storage {#storage}

Kubb writes the files to disk itself. Remove `storage: fsStorage()`, the old default, since a config that still calls it does not load. Replace `memoryStorage()` with [`output.write: false`](/docs/6.x/reference/configuration#outputwrite):

```diff [plugin.test.ts]
- import { memoryStorage } from 'kubb/kit'
- const { files, storage } = await createKubb({ input, output: { path: './gen' }, storage: memoryStorage() }).build()
- const source = await storage.readItem(files[0]!.path)
+ const { files } = await createKubb({ input, output: { path: './gen', write: false } }).generate()
+ const source = files[0]?.text
```

> [!WARNING]
> Kubb ignores a `storage` object of your own without an error, and writes to disk. Only TypeScript reports the option.

- To store files elsewhere, such as in S3, use `output.write: false` in a script and upload each `file.text`. That replaces `defineStorage`, `createStorage`, and the `Storage` type.
- `output.write: false` also skips `output.clean`, the formatter, the linter, and `output.postGenerate`.
- Read `files` from the result of `generate()` in place of `kubb.storage`, or `storage` in a result or hook payload.

## Lockfile and `--check` {#lockfile}

Kubb has no `kubb-lock.json` anymore, so every `kubb generate` generates, formats, and lints.

1. Delete `kubb-lock.json`, also from `.gitattributes`.
2. In CI, replace `--check` with a run and a git diff of your output folder:

   ```diff [.github/workflows/kubb-check.yml]
   - - run: npx kubb generate --check
   + - run: npx kubb generate
   + - run: git add src/gen && git diff --cached --exit-code --stat
   ```

3. Remove `--force`, `--no-lockfile`, `generate({ force, lockfile })`, `Kubb.isUpToDate()`, and `createLockfile`. Nothing replaces them, and Kubb stops with exit code 2 on a removed flag.

- `--dry-run` no longer lists the files that would change. Run `kubb generate` and `git status`, or use the preview in Kubb Studio.
- With `output.clean`, or a formatter, linter, or command that changes the files, every run rewrites them. A dev server that watches them may reload.
- To skip a run, use the cache of a task runner such as Turborepo. Its inputs are the spec, `kubb.config.ts`, the files both refer to, the formatter and linter configs, and the environment variables your config reads. Do not cache a run that reads a URL.

## Security {#security}

Remove the `security` option. Kubb now reads the files and URLs a `$ref` names, with [two fixed limits](/docs/6.x/reference/security#refs): a spec at a URL reads no local file, and a spec in a git repository reads only the files of that repository.

> [!WARNING]
> Kubb ignores `security` without an error, and reads a file or host it refused in v5. Only TypeScript reports the option.

| `security` in v5                                         | In v6                                                                                            |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `read.allow`, `read.extensions`, `net.allow`, or `true`  | Nothing. For a git `input`, move a file from outside the repository into it.                     |
| `read.deny`, `net.deny`, `net.public: false`, or `false` | [Limit the process](/docs/6.x/how-to/recipes#security), with `node --permission` or a container. |
| `net.proxy: true`                                        | Set `NODE_USE_ENV_PROXY=1`. Node.js then uses `HTTP_PROXY` and `HTTPS_PROXY`.                    |
| `net.transport`                                          | Nothing. Kubb calls the global `fetch`, so a script can replace that.                            |

- Once `security` was set, v5 also refused secret files such as `.env`, and by default files outside the project and hosts that are not public. Limit the process to keep that. A `$ref` can still read a secret file inside the project.
- `KUBB_REGISTRY` has no effect. `kubb init`, `add`, and `update` read the registry at `kubb.dev`.

### Self-hosted Studio runners {#security-runner}

In v5, a runner refused secret files, files outside the project, and hosts that are not public, also without `security`. In v6 it reads what `kubb generate` reads. If you do not trust every spec, [limit its container](https://github.com/kubb-labs/kubb/tree/main/docker/runner#limit-the-container).

### Adapters and scripts {#security-harness}

`createKubb`, `parse`, and `validate` get no `harness`. In an adapter:

- Read a file with `node:fs` and a URL with `fetch`.
- When a source of `type: 'path'` has a `root`, [refuse a local file outside it](/docs/6.x/reference/kit/adapters#adapter-members).

These exports have no replacement: `createHarness`, `Harness`, `defaultSecurity`, `nodeTransport`, `isPublicAddress`, `Security`, `SecurityRead`, `SecurityNet`, and `Transport`.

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
| `kubb.setup()`, `kubb.driver`, `kubb.dispose()` | Nothing. `generate()` sets up the build and releases it.       |
| `Driver` from `@kubb/core`                      | `createKubb(config).generate()`, also in a test                |
| The `BuildOutput` type                          | `GenerateResult`                                               |

- In v5, a failed `generate()` returned `success: false`. It now throws an `AggregateError` of `Diagnostics.Error` entries.
- Unlike `build()`, `generate()` also formats, lints, and runs `output.postGenerate`, unless `output.write` is `false`.
- `safeBuild()` threw when Kubb refused a plugin, such as one that needs a newer Kubb. `generate({ throwOnError: false })` returns that in `diagnostics`.

::collapsible{name="other exports removed from @kubb/core"}

These have no replacement, since only Kubb itself used them:

- `printSummary`, `logLevel`, `formatFileRow`, `kubbStorage`, `resolveKubbDir`, `findDeclarations`, and `createFileInliner`.
- `cacheStorage`, `resolveCacheDir`, `Lockfile`, `LockfileOptions`, and `LOCKFILE_NAME`.
- `Diagnostics.update()`, `Diagnostics.isUpdate()`, `UpdateDiagnostic`, and the code `KUBB_UPDATE_AVAILABLE`.
- The payload types of the [removed hooks](#hooks), such as `KubbPluginEndContext`. An event has the type `KubbEvent`.

::

## Hooks {#hooks}

A build now sends [events](/docs/6.x/reference/kit/hooks#events), plain JSON objects you read with `for await`:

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

> [!WARNING]
> `kubb.hooks.hook()` accepts the name of a removed hook without an error, and never calls the listener.

Three [hooks](/docs/6.x/reference/kit/hooks#hooks) are left, for code that acts before the build goes on. Kubb 5.45.5 calls them too, so you can move a listener before you upgrade.

| v5 hook               | v6 hook               | Payload in v6                                                                                      |
| --------------------- | --------------------- | -------------------------------------------------------------------------------------------------- |
| `kubb:build:start`    | `kubb:plugins:start`  | `config` and `adapter`. The event `kubb:step:done` of step `parse` has the title and counts.       |
| `kubb:plugins:end`    | `kubb:plugins:done`   | `config` and `files`, before the write.                                                            |
| `kubb:file:processed` | `kubb:file:processed` | `file`. Read `file.text` for `source`. For `stored`, read the file on disk in `kubb:plugins:done`. |

Every other hook is now an event.

::collapsible{name="the event for each v5 hook"}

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

::

- A listener no longer adds files. Use a plugin's [`finalize`](/docs/6.x/reference/kit/plugins#finalize).
- `Hookable` has only `hook()`, which returns the function that removes its listener, and `callHook()`.
- `Diagnostics.emit(run, diagnostic)`, `runCommand`, `runOutputPasses`, and your own `processOutput` take a [`run`](/docs/6.x/reference/kit/hooks#create-run) in place of `hooks`.

::collapsible{name="changes in @kubb/studio"}

`connectRunner()` and `serveRunner()` return `{ events, closed }` in place of a promise. Read `events`, and await `closed`.

| v5                            | v6                                                                                                              |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `studio:command`              | `studio:request:done`, with `request` for `command`, `message` for `info`, and `status` for `failed`            |
| `studio:warn`, `studio:error` | `studio:message` with a `level`                                                                                 |
| `studio:reconnecting`         | `retryDelayMs` of `studio:disconnected`                                                                         |
| `studio:connected`            | The same name, with `versions.studio` for `studioVersion`. `organization`, `managed`, and `challenge` are gone. |
| The `debug` option            | Nothing. An event has no error stack.                                                                           |

::

## Docker runner {#docker-runner}

> [!WARNING]
> The runner ignores three old variable names without an error. The permission is off until you rename the variable.

| Removed                        | Use instead                    |
| ------------------------------ | ------------------------------ |
| `KUBB_RUNNER_ALLOW_INSTALL`    | `KUBB_RUNNER_ALLOW_ADD`        |
| `KUBB_RUNNER_ALLOW_SAVE_INPUT` | `KUBB_RUNNER_ALLOW_INPUT_EDIT` |
| `KUBB_RUNNER_ALLOW_READ_AST`   | `KUBB_RUNNER_ALLOW_READ_INPUT` |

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

> [!WARNING]
> Kubb ignores `enforce` on a plugin without an error, so the plugin order can change. Use [`dependencies`](/docs/6.x/reference/kit/extensions#dependencies), or the order in `plugins`.

These fail with [`KUBB_INVALID_PLUGIN_OPTIONS`](/docs/6.x/reference/diagnostics#kubb-invalid-plugin-options):

- A plugin with a listener in `hooks`.
- A `setup` that returns anything but its [parts](/docs/6.x/reference/kit/plugins#plugin-parts) or nothing. v5 read another object as the options.
- A plugin or adapter object without `meta: { name }`. A `name` on its own is not enough.

| Removed                                                   | Use instead                                                                                  |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `kubb:plugin:setup`, `kubb:plugin:visit:start`            | `setup`                                                                                      |
| `kubb:plugin:visit:schema`, `kubb:plugin:visit:operation` | A [template](/docs/6.x/reference/kit/templates) with `kind: 'Schema'` or `kind: 'Operation'` |
| `kubb:plugin:visit:end`                                   | A template with `kind: 'Operations'`, or `finalize`                                          |
| `kubb:generate:*`                                         | A template of that kind                                                                      |
| `ctx.setOptions(options)`, `ctx.injectFile(file)`         | `options` and `files: [file]` in what `setup` returns                                        |
| `getPlugin` in the `kubb:build:start` payload             | `ctx.getPlugin(name)`, or `ctx.plugins`                                                      |
| `ctx.hooks`                                               | `ctx.info()`, `ctx.warn()`, `ctx.error()`                                                    |
| `this` in `setup`, `render`, and the printer factory      | [`ctx`](/docs/6.x/reference/kit/context). v5 shows no warning, so search for `this.`         |
| `useKubb`, `useConfig`, `useOptions`                      | `ctx`                                                                                        |
| A resolver another plugin kept in `ctx.memo`              | `ctx.getResolver(name)`                                                                      |
| The types `PluginVisitContext` and `PluginVisitHooks`     | `KitVisitContext`                                                                            |
| The paths of `@kubb/ast`, such as `@kubb/ast/http`        | The same name on `ast` from `kubb/kit`, such as `ast.http`                                   |
| `isAggregation` in a `banner` or `footer` function        | Nothing. It was always `false`.                                                              |

- `ctx.printer` can be `undefined`, so check it before you use it.
- Every `OperationNode` has a `method` and a `path`, so `ast.http.isOperation(node)` is always `true`.
- `JSON.stringify` leaves out the schema a ref points at. Read it with `ast.ref.getTarget(node)`.

::collapsible{name="plugins built on @kubb/core alone"}

A plugin defined with `@kubb/core`, without `kubb/kit`, returns `{ options, files, visitor, finalize }` from `setup`. Any other key fails. Kubb calls `visitor.start(ctx)`, `visitor.visit(node, ctx)` for every schema and operation, then `visitor.end(ctx)`.

::

### Support v5 and v6 {#support-v5-and-v6}

One release can run on both versions. Every replacement works from v5.45, and `finalize` from v5.45.3.

1. List `kubb` as a peer dependency, with the same range in `kubb-extension.json`.
2. Import from `kubb/kit` and `kubb/jsx`, and keep `@kubb/kit` and `@kubb/ast` out of `dependencies`. A plugin that brings its own `@kubb/kit` runs v5 code inside a v6 build.
3. Run your tests against both versions in CI.

```json [package.json]
{
  "engines": { "node": ">=22.22" },
  "peerDependencies": { "kubb": "^5.45.0 || ^6.0.0-beta.0" }
}
```

```json [kubb-extension.json]
{ "compatibility": { "kubb": "^5.45.0 || ^6.0.0-beta.0", "node": ">=22.22" } }
```

- `^6.0.0` leaves out the betas, so write `^6.0.0-beta.0`.
- With `finalize`, write `^5.45.3 || ^6.0.0-beta.1`. `6.0.0-beta.0` does not have it.
- Define the plugin with `kubb/kit`, and return `options`, `files`, and `templates` from `setup`. With `@kubb/core` alone, v5 needs `ctx.setOptions`, which v6 removes.
- Keep the `ast.http.isOperation(node)` check, since a v5 operation can lack a `method`.
