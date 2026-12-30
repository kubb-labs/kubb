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

- Kubb needs Node.js 24.11 or later, or 26 and later. See [Update Node.js](/docs/6.x/migrate/from-v5#update-node). ([#5120](https://github.com/kubb-labs/kubb/pull/5120))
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
