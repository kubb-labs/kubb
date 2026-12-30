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

## v6.0.0-beta.2 — Dec 30, 2026

Update with `npm install kubb@beta`.

### kubb

#### Features

- Kubb and its packages run on every Node.js version from 24 on. Kubb stopped on Node.js 25 and on 24.0 to 24.10 before. See [Update Node.js](/docs/6.x/migrate/from-v5#update-node). ([#5188](https://github.com/kubb-labs/kubb/pull/5188))

#### Bug Fixes

- Report `KUBB_INVALID_CONFIG` for a `defineConfig()` that gets no config object, such as `defineConfig(() => undefined)`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))

### @kubb/cli

#### Breaking Changes

- `kubb add`, `kubb update` and `kubb init` exit with code `3` when an extension is installed but one of its runtime libraries is not. The code was `1` before, the same as for a failed install. Update a script that checks for it. ([#5181](https://github.com/kubb-labs/kubb/pull/5181))

#### Bug Fixes

- Telemetry sends no string value of a plugin option. One-word values, such as `output.path: 'types'`, were sent as written before. This also applies to `@kubb/studio`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))
- Exit with code `130` on Ctrl+C while a spinner shows, also in `kubb studio`. Kubb exited with `0` before, so a script read a canceled run as a finished one. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))
- `kubb init --dry-run` no longer changes a folder without a `package.json`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))
- `kubb validate` prints the right next step when it cannot start, such as installing `@kubb/adapter-oas`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))
- Fix the lines through the banner mascot in terminals with extra line spacing, such as Apple Terminal. ([#5186](https://github.com/kubb-labs/kubb/pull/5186))

### @kubb/core

#### Breaking Changes

- A config that still sets `security`, `parsers` or `storage` stops with `KUBB_INVALID_CONFIG`. Kubb ignored these removed options before. Remove them as described in [Security](/docs/6.x/migrate/from-v5#security), [Parsers](/docs/6.x/migrate/from-v5#parsers) and [Storage](/docs/6.x/migrate/from-v5#storage). ([#5187](https://github.com/kubb-labs/kubb/pull/5187))
- `Diagnostics.update()`, `Diagnostics.isUpdate()`, the `UpdateDiagnostic` type and the code `KUBB_UPDATE_AVAILABLE` are removed. Delete the code that checks for them. The CLI still prints the update notice. ([#5176](https://github.com/kubb-labs/kubb/pull/5176))

#### Bug Fixes

- Keep a file that exists when a template adds one at the same path with `ctx.addFile()`. The new file replaced it before. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))
- Print valid TypeScript for `<Function.Arrow export default>`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))
- Report `KUBB_POST_GENERATE_FAILED`, `KUBB_FORMAT_FAILED` or `KUBB_LINT_FAILED` when Node.js refuses to start a command, and `KUBB_GIT_INPUT_FAILED` when Kubb cannot create the temporary folder for a git `input`. Under `--permission`, a refused `output.postGenerate` command or temporary folder names the missing flag. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))
- Start no further `output.postGenerate` command after a run is canceled between two of them. ([#5188](https://github.com/kubb-labs/kubb/pull/5188))
- Name the plugin or adapter when its factory is in the config without a call. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))

### @kubb/kit

#### Breaking Changes

- `ctx.adapter` in a plugin's `finalize` has the type `Adapter | null`, since a config can have no adapter. Add a check where you read it, such as `ctx.adapter?.name`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))
- `resolver.default.file()` ignores the `file.baseName` and `file.path` overrides of a resolver. Use `resolver.file()` for a file that follows them. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))

#### Bug Fixes

- An empty `include` generates every operation that `exclude` does not match. `include: []` next to an `exclude` left out all operations before. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))
- Pass every field of the document metadata to an `output.banner` or `output.footer` function. Fields such as `meta.license`, `meta.contact` and `meta.tags` were always `undefined` before. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))
- Report `KUBB_INPUT_NOT_FOUND` and say that the `input` is a folder when it points at one. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))

### @kubb/plugin-barrel

#### Bug Fixes

- Accept a file that exports a type and a value with the same name, and two files that each declare a private helper with the same name. Both failed with `KUBB_BARREL_DUPLICATE_EXPORT` before. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))

### @kubb/renderer-jsx

#### Bug Fixes

- `renderJsx` returns complete files, with `kind`, `id`, `name` and `extname` set, so a template can return `renderJsx(element)[0]`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))

### @kubb/studio

#### Breaking Changes

- `kubb studio pair` refuses `--allow-*`, `--config` and `--attach`, which never had an effect. Pass `--allow-*` to `kubb studio start` or `kubb studio run`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))

#### Bug Fixes

- Print `Expires never` for a build that Kubb Studio keeps, such as a release. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))
- Say where to create a token when `KUBB_TOKEN` is missing: Settings › Organization › Integrations. ([#5187](https://github.com/kubb-labs/kubb/pull/5187))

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
