---
title: Changelog
description: Track all updates, features, and improvements to Kubb
layout: doc
sidebar: false
pageClass: changelog
outline: 2
---

# Changelog

The [v5 changelog](/docs/5.x/changelog) holds the releases before v6.

## v6.0.0-beta.3 — Dec 31, 2026

Update with `npm install kubb@beta`. Most breaking changes link to their part of [Upgrade from v5 to v6](/docs/6.x/migrate/from-v5).

### kubb

#### Breaking Changes

- Kubb writes the barrel files itself, and `@kubb/plugin-barrel` has no v6 release. `output.barrel` works as before. Remove `pluginBarrel()` from `plugins` and uninstall the package. See [Barrel files](/docs/6.x/migrate/from-v5#barrel-files). ([#5203](https://github.com/kubb-labs/kubb/pull/5203))

#### Features

- Test a template without a spec file with [`renderTemplate`](/docs/6.x/reference/kit/testing) from `kubb/kit/testing`. ([#5227](https://github.com/kubb-labs/kubb/pull/5227))
- An install of `kubb` takes about 6.4 MB in place of 27 MB. On a platform other than macOS, Linux or Windows on x64 or arm64, also install `@yuku-toolchain/wasm`. See [Installation](/docs/6.x/introduction/installation). ([#5230](https://github.com/kubb-labs/kubb/pull/5230), [#5241](https://github.com/kubb-labs/kubb/pull/5241), [#5252](https://github.com/kubb-labs/kubb/pull/5252))
- Generation is faster on a large spec. On the GitHub REST API spec, naming takes about 0.2 s less, and so does locating diagnostics in a JSON spec. ([#5235](https://github.com/kubb-labs/kubb/pull/5235), [#5237](https://github.com/kubb-labs/kubb/pull/5237))

### @kubb/cli

#### Bug Fixes

- Refuse to run on Node.js 26.0.0 to 26.15.0, which have CVE-2026-143945. Update to 26.15.1 or later. Node.js 24 is not affected. See [Update Node.js](/docs/6.x/migrate/from-v5#update-node). ([#5191](https://github.com/kubb-labs/kubb/pull/5191))
- `kubb init` no longer fails on a `package.json` without `scripts`. ([#5238](https://github.com/kubb-labs/kubb/pull/5238))

### @kubb/core

#### Breaking Changes

- `createKubb` takes one config or an array, and replaces `Kubb.generate()` and `new Kubb()`. Import it from `kubb` to get the `defineConfig` defaults. See [Run a build from code](/docs/6.x/migrate/from-v5#run-a-build-from-code). ([#5228](https://github.com/kubb-labs/kubb/pull/5228))
- Listen to a generation with `kubb.on()` or `run.on()`. They replace `Hookable`, `kubb.hooks` and the `hooks` option, also in `@kubb/build`, `@kubb/studio` and `unplugin-kubb`. See [Hooks](/docs/6.x/migrate/from-v5#hooks). ([#5201](https://github.com/kubb-labs/kubb/pull/5201))
- `createKubb` from `@kubb/core` writes barrel files without `pluginBarrel()`. ([#5203](https://github.com/kubb-labs/kubb/pull/5203))
- Kubb ignores `provides`, `requires` and `media` in `kubb-extension.json`. Use `dependencies` for a plugin that must be in the config. `compatibility` takes only semver ranges, so a value such as `latest` makes the manifest invalid. See [Plugin authors](/docs/6.x/migrate/from-v5#plugin-authors). ([#5195](https://github.com/kubb-labs/kubb/pull/5195))

#### Features

- Set `placeholder` and `multiline` on an option in `kubb-extension.json` to change its field in Kubb Studio. See [Option entries](/docs/6.x/reference/kit/manifest#option-entries). ([#5198](https://github.com/kubb-labs/kubb/pull/5198))

#### Bug Fixes

- Accept `undefined` for an optional option when your project turns on `exactOptionalPropertyTypes`. ([#5219](https://github.com/kubb-labs/kubb/pull/5219), [#5221](https://github.com/kubb-labs/kubb/pull/5221))
- A plugin option set to `undefined` keeps its default. ([#5238](https://github.com/kubb-labs/kubb/pull/5238))

### @kubb/kit

#### Breaking Changes

- A plugin adds files only by returning them, from `setup`, a template's `render` or `finalize`. `ctx.addFile()`, `ctx.upsertFile()` and `ctx.dispatch()` are removed. See [Plugin authors](/docs/6.x/migrate/from-v5#plugin-authors). ([#5202](https://github.com/kubb-labs/kubb/pull/5202))
- `defineExtension` from `@kubb/core` takes the same `setup` as the one from `kubb/kit`. Replace its `visitor` part with `templates`, and the types `KitSetupContext` and `KitVisitContext` with `KubbPluginSetupContext` and `TemplateContext`. See [Plugin authors](/docs/6.x/migrate/from-v5#plugin-authors). ([#5205](https://github.com/kubb-labs/kubb/pull/5205))
- A value that is not there is `undefined` in place of `null`, such as the result of `resolver.default.options()`, `ast.schema.narrow()` and `ast.ref.getName()`. Update checks such as `=== null`. JSX props such as those of `File` and `Const` no longer take `null`. ([#5238](https://github.com/kubb-labs/kubb/pull/5238))
- `assertPluginOption`, `assertValidConfig`, `assertTree` and `snapshotTree` are removed. To refuse an option value, throw a `Diagnostics.Error` with the code `KUBB_INVALID_PLUGIN_OPTIONS`. See [Plugin authors](/docs/6.x/migrate/from-v5#plugin-authors). ([#5224](https://github.com/kubb-labs/kubb/pull/5224))
- `memo.create()` is removed. Pass `memo` a `Map`, a `WeakMap` or the new `BoundedMap`. See [Memo caches](/docs/6.x/reference/kit/plugins#memo-cache). ([#5258](https://github.com/kubb-labs/kubb/pull/5258))

### @kubb/ast

#### Bug Fixes

- `ast.factory.createSchema` treats `undefined` as not set. Before, `primitive: undefined` replaced the default. ([#5223](https://github.com/kubb-labs/kubb/pull/5223))

### @kubb/adapter-oas

#### Bug Fixes

- Keep a `default: null` on a schema that is not nullable. Before, the default of its `$ref` target or `allOf` member replaced it. ([#5238](https://github.com/kubb-labs/kubb/pull/5238))
- Type a request or response body with `schema: false` as `never`. ([#5238](https://github.com/kubb-labs/kubb/pull/5238))

### @kubb/renderer-jsx

#### Bug Fixes

- An npm upgrade from v5 no longer fails with `Cannot find module '@kubb/renderer-jsx'`. ([#5193](https://github.com/kubb-labs/kubb/pull/5193))

### @kubb/studio

#### Features

- Keep the Kubb Studio token in the system keychain, next to the runner key. Install `@napi-rs/keyring` next to `kubb` and pair again. Without that package or a keychain, both stay in a file in `KUBB_HOME`. See [`kubb studio`](/docs/6.x/reference/commands/studio#less-common-cases). ([#5232](https://github.com/kubb-labs/kubb/pull/5232), [#5252](https://github.com/kubb-labs/kubb/pull/5252))
- A runner that pairs also gets a post-quantum key. Pair an existing runner again to add one. ([#5251](https://github.com/kubb-labs/kubb/pull/5251))

#### Bug Fixes

- Compare files by their full SHA-256. The first `kubb studio build` after the update lists every file as modified. ([#5250](https://github.com/kubb-labs/kubb/pull/5250), [#5251](https://github.com/kubb-labs/kubb/pull/5251))
- `kubb studio push` says that it timed out, or names the network error, when Studio does not answer. ([#5192](https://github.com/kubb-labs/kubb/pull/5192))

### unplugin-kubb

#### Features

- The Vite plugin, the Astro integration and the Nuxt module generate when the dev server starts, so you no longer run `kubb generate` first. ([#5257](https://github.com/kubb-labs/kubb/pull/5257))
- The Nuxt module works with Nuxt 5 and Nitro 3, and Nitro code such as `server/api` can import a spec. See [Nuxt](/docs/6.x/integrations/build-tools/nuxt). ([#5257](https://github.com/kubb-labs/kubb/pull/5257))
- Set the folder where the plugin looks for `kubb.config.ts` with `cwd`. The Nuxt module uses the root of the Nuxt app. See [Options](/docs/6.x/integrations/build-tools#options). ([#5254](https://github.com/kubb-labs/kubb/pull/5254))

#### Bug Fixes

- Load an imported `*.openapi.yaml` spec in the server build of Nuxt and in `nuxt dev`. ([#5254](https://github.com/kubb-labs/kubb/pull/5254))
- In watch mode, reload an imported spec when a file it refers to with `$ref` changes. ([#5254](https://github.com/kubb-labs/kubb/pull/5254))
- Load a fixed `kubb.config.ts` on the next build, without a restart. ([#5254](https://github.com/kubb-labs/kubb/pull/5254))

## v6.0.0-beta.1 — Dec 30, 2026

Update with `npm install kubb@beta`. Each breaking change links to its part of [Upgrade from v5 to v6](/docs/6.x/migrate/from-v5).

### kubb

#### Breaking Changes

- `generate()` is the one way to run a build from code, and it throws when the run fails. Replace `build()` with `generate()`, and `safeBuild()` with `generate({ throwOnError: false })`. See [Run a build from code](/docs/6.x/migrate/from-v5#run-a-build-from-code). ([#5135](https://github.com/kubb-labs/kubb/pull/5135))
- Follow a build with `events` and stop it with `cancel()`, both on `Kubb.generate(configs)`. Every `kubb:*` hook is removed except `kubb:file:processed`, `kubb:plugins:start` and `kubb:plugins:done`. See [Hooks](/docs/6.x/migrate/from-v5#hooks). ([#5136](https://github.com/kubb-labs/kubb/pull/5136), [#5143](https://github.com/kubb-labs/kubb/pull/5143))

### @kubb/cli

#### Breaking Changes

- `kubb-lock.json` is removed, and so are the `--check`, `--force` and `--no-lockfile` flags. `kubb generate` now generates, formats and lints on every run. Delete the file, and replace `--check` in CI with a run and a git diff. See [Lockfile and `--check`](/docs/6.x/migrate/from-v5#lockfile). ([#5162](https://github.com/kubb-labs/kubb/pull/5162))
- `kubb generate --dry-run` no longer lists the files that would change. To see them, run `kubb generate` and `git status`. ([#5162](https://github.com/kubb-labs/kubb/pull/5162))
- `kubb generate` no longer counts the lines a run adds and deletes, such as `+312 −47`. It still lists the added, modified and deleted files. ([#5161](https://github.com/kubb-labs/kubb/pull/5161), [#5162](https://github.com/kubb-labs/kubb/pull/5162))
- The `kubb studio` commands moved to `@kubb/studio`, and `kubb` installs it for you. With only `@kubb/cli`, `kubb studio` prints how to install it. ([#5161](https://github.com/kubb-labs/kubb/pull/5161))
- `kubb init`, `kubb add` and `kubb update` read the registry at `kubb.dev` only. `KUBB_REGISTRY` has no effect. ([#5137](https://github.com/kubb-labs/kubb/pull/5137))

#### Bug Fixes

- `kubb init` says why it stops when no version of a plugin supports your Kubb or Node.js version. ([#5163](https://github.com/kubb-labs/kubb/pull/5163))
- Hide the password and query string of a spec URL in the terminal output. ([#5169](https://github.com/kubb-labs/kubb/pull/5169))

### @kubb/core

#### Breaking Changes

- The `security` option is removed. Kubb ignores one that is still in your config, so it then reads a file or host that the option refused in v5. A spec in a git repository can still refer to URLs, but not to local files outside that repository. See [Security](/docs/6.x/migrate/from-v5#security). ([#5137](https://github.com/kubb-labs/kubb/pull/5137))
- The `storage` option is replaced by [`output.write`](/docs/6.x/reference/configuration#outputwrite). Remove `fsStorage()`, and replace `memoryStorage()` with `output.write: false`, which puts the source of each file in `file.text`. See [Storage](/docs/6.x/migrate/from-v5#storage). ([#5134](https://github.com/kubb-labs/kubb/pull/5134))
- `Hookable` has only `hook()`, which returns the function that removes its listener, and `callHook()`. `addHooks`, `removeHook`, `removeAllHooks` and `listenerCount` are removed. See [Hooks](/docs/6.x/migrate/from-v5#hooks). ([#5143](https://github.com/kubb-labs/kubb/pull/5143))
- Exports that only other Kubb packages used are removed, such as `printSummary`, `logLevel` and `kubbStorage`. See [Run a build from code](/docs/6.x/migrate/from-v5#run-a-build-from-code). ([#5143](https://github.com/kubb-labs/kubb/pull/5143))

#### Features

- Register the diagnostic codes of your own package with `Diagnostics.register()`. ([#5143](https://github.com/kubb-labs/kubb/pull/5143))
- Kubb treats a spec of another format, such as AsyncAPI, the same as OpenAPI. `include`, `exclude` and `override` match any node that has the field. ([#5161](https://github.com/kubb-labs/kubb/pull/5161))
- The `'full'` banner prints `Version` in place of `OpenAPI spec version`, so that line changes in every generated file that has it. ([#5161](https://github.com/kubb-labs/kubb/pull/5161))

#### Bug Fixes

- Hide the password and query string of a spec URL in errors and in the `'full'` banner. ([#5169](https://github.com/kubb-labs/kubb/pull/5169))

### @kubb/kit

#### Breaking Changes

- A plugin returns everything it does from `setup`. `hooks`, `enforce`, `ctx.setOptions` and `ctx.injectFile` are removed, and so is `isAggregation` in a `banner` or `footer` function. Move a `kubb:plugins:end` listener to [`finalize`](/docs/6.x/reference/kit/plugins#finalize), and replace `enforce` with `dependencies`. See [Plugin authors](/docs/6.x/migrate/from-v5#plugin-authors). ([#5132](https://github.com/kubb-labs/kubb/pull/5132), [#5136](https://github.com/kubb-labs/kubb/pull/5136), [#5143](https://github.com/kubb-labs/kubb/pull/5143))

### @kubb/ast

#### Breaking Changes

- The subpaths are removed. Replace an import from `@kubb/ast/http` with `ast.http` from `kubb/kit`. See [Plugin authors](/docs/6.x/migrate/from-v5#plugin-authors). ([#5143](https://github.com/kubb-labs/kubb/pull/5143))

### @kubb/adapter-oas

#### Bug Fixes

- Follow a `$ref` that points at another `$ref`, for a parameter, request body, response, header or path item. ([#5143](https://github.com/kubb-labs/kubb/pull/5143))

### @kubb/studio

#### Breaking Changes

- `connectRunner()` and `serveRunner()` return `{ events, closed }` in place of a promise. Read `events` where you had a `studio:*` listener, and await `closed`. See [Hooks](/docs/6.x/migrate/from-v5#hooks). ([#5143](https://github.com/kubb-labs/kubb/pull/5143))
- `studio:command` is now `studio:request:done`, `studio:warn` and `studio:error` are `studio:message` with a `level`, and `studio:reconnecting` is part of `studio:disconnected`. ([#5143](https://github.com/kubb-labs/kubb/pull/5143))

## v6.0.0-beta.0 — Dec 29, 2026

The first beta of v6. Install it with `npm install kubb@beta` and follow [Upgrade from v5 to v6](/docs/6.x/migrate/from-v5).

### kubb

#### Breaking Changes

- Kubb needs Node.js 24.11 or later, but not 25. See [Update Node.js](/docs/6.x/migrate/from-v5#update-node). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))
- Every package is ESM only. `require('kubb')` still works, since Node.js 24 loads ESM with `require`. See [ESM only](/docs/6.x/migrate/from-v5#esm-only). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))

### @kubb/cli

#### Bug Fixes

- `kubb add` lists only extensions that support the Kubb version of your project. ([#5120](https://github.com/kubb-labs/kubb/pull/5120))

### @kubb/core

#### Breaking Changes

- Parsers are removed, including `@kubb/parser-ts`. Kubb ignores `parsers` in a config, so move the `extension` option to [`output.extension`](/docs/6.x/reference/configuration#outputextension). See [Parsers](/docs/6.x/migrate/from-v5#parsers). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))

### @kubb/kit

#### Breaking Changes

- Every API that v5 [deprecated](/docs/5.x/reference/deprecations) is removed. A `setup` returns its parts, and hooks and templates read the build from `ctx`. See [Plugin authors](/docs/6.x/migrate/from-v5#plugin-authors). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))
