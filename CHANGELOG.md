# Changelog

## v6.0.0-beta.3 — Dec 31, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Accept `undefined` for optional options when your project turns on TypeScript's `exactOptionalPropertyTypes`. ([#5219](https://github.com/kubb-labs/kubb/pull/5219), [`6335909`](https://github.com/kubb-labs/kubb/commit/6335909d9a0b2a19e51c9b0ccda17f9ee8f133e5))
  
  Before, a config such as `{ output: { path: './src/gen', clean: undefined } }` failed to typecheck with that flag. The same goes for plugin and adapter options, `defineExtension`, `ctx.file()`, JSX props such as `<Origin pointer>`, and the AST nodes a plugin builds. Projects without the flag see no difference.
- Name casing is about three times faster. `camelCase` and `pascalCase` now read ASCII text in one pass, and the names they return are the same. Generation of the GitHub REST API spec takes about 0.2 s less. ([#5235](https://github.com/kubb-labs/kubb/pull/5235), [`38336fc`](https://github.com/kubb-labs/kubb/commit/38336fcddba22bea4f7ffd514c6ac8031f08a9f7))
- Add `placeholder` and `multiline` to the option entries of `kubb-extension.json`. ([#5198](https://github.com/kubb-labs/kubb/pull/5198), [`b6c8c2b`](https://github.com/kubb-labs/kubb/commit/b6c8c2bdaa51d334139a8231cea71f508a37fa9b))
  
  - `placeholder` is an example that Kubb Studio shows in an empty `text`, `number`, or `list` field.
  - `multiline` gives a `text` option a field for several lines, such as a file banner.
  
  ```diff
  -  { "key": "banner", "path": ["output", "banner"], "label": "Banner", "type": "text" }
  +  { "key": "banner", "path": ["output", "banner"], "label": "Banner", "type": "text", "placeholder": "/* eslint-disable */", "multiline": true }
  ```
- Use `undefined` for a value that is not there, and keep `null` for a value that is `null` on purpose. ([#5238](https://github.com/kubb-labs/kubb/pull/5238), [`ea10061`](https://github.com/kubb-labs/kubb/commit/ea1006110e929b1a8b1be3a24853da66f9cbfea3))
  
  These return or hold `undefined` where they had `null`:
  
  - `@kubb/core`: `ResolvedPluginOptions.group`, `resolver.default.banner()` and `footer()`, `resolver.default.options()` and `ctx.from().options()`, `FinalizeContext.adapter`, `GenerateResult.input` and `document`, `RefName.import`. An adapter can leave `document` out of its `parse` result. A successful `CommandResult` has no `error` key.
  - `@kubb/ast`: `ast.schema.narrow()`, `ast.ref.getName()`, `SchemaNode.name`, `InputMeta.baseURL`, and the File and Code node fields such as `banner`, `footer`, `export` and `root`. `ContentNode.keysToOmit` is left out when there is nothing to omit.
  - `@kubb/kit`: `childName()`, and the `parentName` and `prefix` options no longer take `null`.
  - `@kubb/schema-json`: `Refs.resolve()`, `resolveNode()`, `resolveMergedNode()` and `deref()`.
  - `@kubb/renderer-jsx`: the `File`, `Code`, `Const`, `Function` and `Type` props no longer take `null`. `kubb-file` has no `id` prop.
  - `@kubb/studio`: the `@kubb/studio/protocol` types use `x?: T`, and the runner leaves a key out where it sent `undefined`. `GenerateInput.config` is optional.
  
  ```diff
  - if (resolver.default.options(node, { options }) === null) return
  + if (resolver.default.options(node, { options }) === undefined) return
  ```
  
  Fixes:
  
  - A `default: null` on a schema that is not nullable is no longer replaced by the default of its `$ref` target or `allOf` member.
  - A request or response body with `schema: false` is typed `never`.
  - `integerType: undefined` keeps the `'bigint'` default, and a plugin option set to `undefined` keeps its default.
  - The `at:` line of a diagnostic at the root of the spec is printed again in the agent layout.
  - Two union members that differ only by an unset name are deduped.
  - `kubb studio build` accepts a reply where Kubb Studio sends `null` for an optional field.
  - The runner no longer lets an `undefined` option value from Kubb Studio overwrite the option on disk.
  - `<Schema>` renders its children when the printer returns an empty string.
  - `kubb init` no longer fails on a `package.json` without a `scripts` object.
- Installing `kubb` now takes about 13 MB on disk in place of 27 MB. ([#5230](https://github.com/kubb-labs/kubb/pull/5230), [`fdf0486`](https://github.com/kubb-labs/kubb/commit/fdf04867f4bb969fbbb94abef5268aaf8b2aab2f))
  
  - The packages ship minified JavaScript with source maps that hold no source text. Function and class names are kept, so a stack trace still names its frames. Run Node with `--enable-source-maps` to get the original file and line.
  - Pure JavaScript dependencies, such as `js-yaml`, `gunshi`, `@clack/prompts`, and `@readme/openapi-parser`, are bundled into each package and no longer installed next to it.
  - `kubb generate --watch` uses Node's `fs.watch` in place of `chokidar`.
  - `@kubb/studio` and `@kubb/build` call `fetch` directly, and `ofetch` is removed.
  - `pretty-ms` is removed. Durations print as before.
- Three internal files are gone from the `dist` folder of `unplugin-kubb`, and one file in `@kubb/adapter-oas` has a kebab-case name. No export of `package.json` changes. ([#5207](https://github.com/kubb-labs/kubb/pull/5207), [`3b18b83`](https://github.com/kubb-labs/kubb/commit/3b18b83639fe532584895c345ece0ff2d9561bfe))
  
  - `unplugin-kubb`: `generateModule`, `stripTypes`, and `unpluginFactory` no longer have a file of their own. Import `generateModule` and `unpluginFactory` from `unplugin-kubb`. `stripTypes` was never public.
  - `@kubb/adapter-oas`: `validateWorker.js` is now `validate-worker.js`.
  
  This only matters when you import a file by its path inside `dist`.

### @kubb/ast

#### Breaking Changes

- Use `undefined` for a value that is not there, and keep `null` for a value that is `null` on purpose. ([#5238](https://github.com/kubb-labs/kubb/pull/5238), [`ea10061`](https://github.com/kubb-labs/kubb/commit/ea1006110e929b1a8b1be3a24853da66f9cbfea3))
  
  These return or hold `undefined` where they had `null`:
  
  - `@kubb/core`: `ResolvedPluginOptions.group`, `resolver.default.banner()` and `footer()`, `resolver.default.options()` and `ctx.from().options()`, `FinalizeContext.adapter`, `GenerateResult.input` and `document`, `RefName.import`. An adapter can leave `document` out of its `parse` result. A successful `CommandResult` has no `error` key.
  - `@kubb/ast`: `ast.schema.narrow()`, `ast.ref.getName()`, `SchemaNode.name`, `InputMeta.baseURL`, and the File and Code node fields such as `banner`, `footer`, `export` and `root`. `ContentNode.keysToOmit` is left out when there is nothing to omit.
  - `@kubb/kit`: `childName()`, and the `parentName` and `prefix` options no longer take `null`.
  - `@kubb/schema-json`: `Refs.resolve()`, `resolveNode()`, `resolveMergedNode()` and `deref()`.
  - `@kubb/renderer-jsx`: the `File`, `Code`, `Const`, `Function` and `Type` props no longer take `null`. `kubb-file` has no `id` prop.
  - `@kubb/studio`: the `@kubb/studio/protocol` types use `x?: T`, and the runner leaves a key out where it sent `undefined`. `GenerateInput.config` is optional.
  
  ```diff
  - if (resolver.default.options(node, { options }) === null) return
  + if (resolver.default.options(node, { options }) === undefined) return
  ```
  
  Fixes:
  
  - A `default: null` on a schema that is not nullable is no longer replaced by the default of its `$ref` target or `allOf` member.
  - A request or response body with `schema: false` is typed `never`.
  - `integerType: undefined` keeps the `'bigint'` default, and a plugin option set to `undefined` keeps its default.
  - The `at:` line of a diagnostic at the root of the spec is printed again in the agent layout.
  - Two union members that differ only by an unset name are deduped.
  - `kubb studio build` accepts a reply where Kubb Studio sends `null` for an optional field.
  - The runner no longer lets an `undefined` option value from Kubb Studio overwrite the option on disk.
  - `<Schema>` renders its children when the printer returns an empty string.
  - `kubb init` no longer fails on a `package.json` without a `scripts` object.

#### Bug Fixes

- Accept `undefined` for optional options when your project turns on TypeScript's `exactOptionalPropertyTypes`. ([#5219](https://github.com/kubb-labs/kubb/pull/5219), [`6335909`](https://github.com/kubb-labs/kubb/commit/6335909d9a0b2a19e51c9b0ccda17f9ee8f133e5))
  
  Before, a config such as `{ output: { path: './src/gen', clean: undefined } }` failed to typecheck with that flag. The same goes for plugin and adapter options, `defineExtension`, `ctx.file()`, JSX props such as `<Origin pointer>`, and the AST nodes a plugin builds. Projects without the flag see no difference.
- Treat `undefined` as not set in `ast.factory.createSchema`. Before, `primitive: undefined` and `properties: undefined` replaced the default value. ([#5223](https://github.com/kubb-labs/kubb/pull/5223), [`2c7866f`](https://github.com/kubb-labs/kubb/commit/2c7866f97569ddcf5a156dcb35afd929a5e8f08e))
- `createFile` merges the imports, exports and sources of a file about 20% faster. Each import name is looked up in the source once, a file with one import skips the sort, and the file text is collected in one pass. The files it returns are the same. ([#5242](https://github.com/kubb-labs/kubb/pull/5242), [`00a4293`](https://github.com/kubb-labs/kubb/commit/00a42934b812de2645359ab2b071a1b282657281))

### @kubb/build

#### Breaking Changes

- Listen to a generation with `kubb.on` or `run.on`. They replace `Hookable` and the `hooks` option. ([#5201](https://github.com/kubb-labs/kubb/pull/5201), [`bde6791`](https://github.com/kubb-labs/kubb/commit/bde6791725d6a074b398aec5abe3bc77c956fec2))
  
  - Add `run.on(type, listener)` for `kubb:plugins:start`, `kubb:plugins:done`, and `kubb:file:processed`. The generation waits for each listener.
  - Add `kubb.on(type, listener)`, which listens to the run of a `createKubb` instance. That run is `options.run`, or one the instance makes.
  - Remove `Hookable`, `KubbHooks`, `Kubb.KubbHooksRegistry`, `kubb.hooks`, and the `hooks` option of `createKubb`, `Kubb.generate`, `createBuild`, `connectRunner`, `serveRunner`, and `generateModule` of `unplugin-kubb`.
  - Remove the types `KubbPluginsStartContext`, `KubbPluginsDoneContext`, and `KubbFileProcessedContext`. Use `RunListenerPayloads`, such as `RunListenerPayloads['kubb:plugins:done']`.
  - Add `onRun` to `connectRunner` and `serveRunner`, called with each run before it starts.
  
  ```diff [generate.ts]
  - const hooks = new Hookable<KubbHooks>()
  - hooks.hook('kubb:plugins:done', onDone)
  - createKubb(config, { hooks, run })
  + run.on('kubb:plugins:done', onDone)
  + createKubb(config, { run })
  ```

#### Bug Fixes

- Accept `undefined` for optional options when your project turns on TypeScript's `exactOptionalPropertyTypes`. ([#5219](https://github.com/kubb-labs/kubb/pull/5219), [`6335909`](https://github.com/kubb-labs/kubb/commit/6335909d9a0b2a19e51c9b0ccda17f9ee8f133e5))
  
  Before, a config such as `{ output: { path: './src/gen', clean: undefined } }` failed to typecheck with that flag. The same goes for plugin and adapter options, `defineExtension`, `ctx.file()`, JSX props such as `<Origin pointer>`, and the AST nodes a plugin builds. Projects without the flag see no difference.
- Use `undefined` for a value that is not there, and keep `null` for a value that is `null` on purpose. ([#5238](https://github.com/kubb-labs/kubb/pull/5238), [`ea10061`](https://github.com/kubb-labs/kubb/commit/ea1006110e929b1a8b1be3a24853da66f9cbfea3))
  
  These return or hold `undefined` where they had `null`:
  
  - `@kubb/core`: `ResolvedPluginOptions.group`, `resolver.default.banner()` and `footer()`, `resolver.default.options()` and `ctx.from().options()`, `FinalizeContext.adapter`, `GenerateResult.input` and `document`, `RefName.import`. An adapter can leave `document` out of its `parse` result. A successful `CommandResult` has no `error` key.
  - `@kubb/ast`: `ast.schema.narrow()`, `ast.ref.getName()`, `SchemaNode.name`, `InputMeta.baseURL`, and the File and Code node fields such as `banner`, `footer`, `export` and `root`. `ContentNode.keysToOmit` is left out when there is nothing to omit.
  - `@kubb/kit`: `childName()`, and the `parentName` and `prefix` options no longer take `null`.
  - `@kubb/schema-json`: `Refs.resolve()`, `resolveNode()`, `resolveMergedNode()` and `deref()`.
  - `@kubb/renderer-jsx`: the `File`, `Code`, `Const`, `Function` and `Type` props no longer take `null`. `kubb-file` has no `id` prop.
  - `@kubb/studio`: the `@kubb/studio/protocol` types use `x?: T`, and the runner leaves a key out where it sent `undefined`. `GenerateInput.config` is optional.
  
  ```diff
  - if (resolver.default.options(node, { options }) === null) return
  + if (resolver.default.options(node, { options }) === undefined) return
  ```
  
  Fixes:
  
  - A `default: null` on a schema that is not nullable is no longer replaced by the default of its `$ref` target or `allOf` member.
  - A request or response body with `schema: false` is typed `never`.
  - `integerType: undefined` keeps the `'bigint'` default, and a plugin option set to `undefined` keeps its default.
  - The `at:` line of a diagnostic at the root of the spec is printed again in the agent layout.
  - Two union members that differ only by an unset name are deduped.
  - `kubb studio build` accepts a reply where Kubb Studio sends `null` for an optional field.
  - The runner no longer lets an `undefined` option value from Kubb Studio overwrite the option on disk.
  - `<Schema>` renders its children when the printer returns an empty string.
  - `kubb init` no longer fails on a `package.json` without a `scripts` object.
- Ship the code that the CLI, Kubb Studio, and the bundler plugin share once, inside `@kubb/core`, where each package used to bundle its own copy. `@kubb/core` gets two internal entries for it, `@kubb/core/internal` and `@kubb/core/internal/terminal`. They are not a public API and can change in any release. ([#5247](https://github.com/kubb-labs/kubb/pull/5247), [`97435df`](https://github.com/kubb-labs/kubb/commit/97435df3d211ddc048933336caffc8edd925e525))
- Installing `kubb` now takes about 13 MB on disk in place of 27 MB. ([#5230](https://github.com/kubb-labs/kubb/pull/5230), [`fdf0486`](https://github.com/kubb-labs/kubb/commit/fdf04867f4bb969fbbb94abef5268aaf8b2aab2f))
  
  - The packages ship minified JavaScript with source maps that hold no source text. Function and class names are kept, so a stack trace still names its frames. Run Node with `--enable-source-maps` to get the original file and line.
  - Pure JavaScript dependencies, such as `js-yaml`, `gunshi`, `@clack/prompts`, and `@readme/openapi-parser`, are bundled into each package and no longer installed next to it.
  - `kubb generate --watch` uses Node's `fs.watch` in place of `chokidar`.
  - `@kubb/studio` and `@kubb/build` call `fetch` directly, and `ofetch` is removed.
  - `pretty-ms` is removed. Durations print as before.
- The file fingerprints that `kubb studio build` and a Studio runner send are now the full SHA-256 of each file, not 64 bits of its SHA-1. Two different files can no longer be made to share a fingerprint and show as unchanged. The first build after the upgrade lists every file as modified, because Studio compares it with fingerprints from the older version. ([#5250](https://github.com/kubb-labs/kubb/pull/5250), [`4605b3f`](https://github.com/kubb-labs/kubb/commit/4605b3f072086fbd4488042fe122edd409b1019d))

### @kubb/cli

#### Breaking Changes

- Remove `provides` and `requires` from `kubb-extension.json`, and the `ExtensionManifestCapability` type. ([#5195](https://github.com/kubb-labs/kubb/pull/5195), [`795ed45`](https://github.com/kubb-labs/kubb/commit/795ed456e853360348a9066217e32a6e5e2ac3c9))
  
  - Kubb ignores both fields in an existing manifest. Use `dependencies` for a plugin that must be in the config.
  - `kubb init` and `kubb add` no longer check for a plugin that provides `types`. Without one, `kubb generate` fails. The official client, query, and MCP plugins name the plugins to add, and a custom plugin that calls `ctx.from('types')` reports that `types` is missing.
  - `provides` in the parts a plugin returns from `setup` still works.

#### Bug Fixes

- `@kubb/core` no longer depends on `jiti`. Only `@kubb/cli`, `@kubb/studio`, and `unplugin-kubb`, which load a `kubb.config.ts`, install it. This takes about 1.7 MB off an install of `@kubb/core`, `@kubb/adapter-oas`, `@kubb/kit`, `@kubb/schema-json`, or `@kubb/build` without `kubb`. ([#5256](https://github.com/kubb-labs/kubb/pull/5256), [`666e5a0`](https://github.com/kubb-labs/kubb/commit/666e5a01111a5962704b1032b642a7d20b2a2696))
- Use `undefined` for a value that is not there, and keep `null` for a value that is `null` on purpose. ([#5238](https://github.com/kubb-labs/kubb/pull/5238), [`ea10061`](https://github.com/kubb-labs/kubb/commit/ea1006110e929b1a8b1be3a24853da66f9cbfea3))
  
  These return or hold `undefined` where they had `null`:
  
  - `@kubb/core`: `ResolvedPluginOptions.group`, `resolver.default.banner()` and `footer()`, `resolver.default.options()` and `ctx.from().options()`, `FinalizeContext.adapter`, `GenerateResult.input` and `document`, `RefName.import`. An adapter can leave `document` out of its `parse` result. A successful `CommandResult` has no `error` key.
  - `@kubb/ast`: `ast.schema.narrow()`, `ast.ref.getName()`, `SchemaNode.name`, `InputMeta.baseURL`, and the File and Code node fields such as `banner`, `footer`, `export` and `root`. `ContentNode.keysToOmit` is left out when there is nothing to omit.
  - `@kubb/kit`: `childName()`, and the `parentName` and `prefix` options no longer take `null`.
  - `@kubb/schema-json`: `Refs.resolve()`, `resolveNode()`, `resolveMergedNode()` and `deref()`.
  - `@kubb/renderer-jsx`: the `File`, `Code`, `Const`, `Function` and `Type` props no longer take `null`. `kubb-file` has no `id` prop.
  - `@kubb/studio`: the `@kubb/studio/protocol` types use `x?: T`, and the runner leaves a key out where it sent `undefined`. `GenerateInput.config` is optional.
  
  ```diff
  - if (resolver.default.options(node, { options }) === null) return
  + if (resolver.default.options(node, { options }) === undefined) return
  ```
  
  Fixes:
  
  - A `default: null` on a schema that is not nullable is no longer replaced by the default of its `$ref` target or `allOf` member.
  - A request or response body with `schema: false` is typed `never`.
  - `integerType: undefined` keeps the `'bigint'` default, and a plugin option set to `undefined` keeps its default.
  - The `at:` line of a diagnostic at the root of the spec is printed again in the agent layout.
  - Two union members that differ only by an unset name are deduped.
  - `kubb studio build` accepts a reply where Kubb Studio sends `null` for an optional field.
  - The runner no longer lets an `undefined` option value from Kubb Studio overwrite the option on disk.
  - `<Schema>` renders its children when the printer returns an empty string.
  - `kubb init` no longer fails on a `package.json` without a `scripts` object.
- Add `Diagnostics.errors`, which returns the problems that fail a generation. The `kubb` command now starts through the `@kubb/cli` launcher, so both packages share one Node.js version check and print errors the same way. ([#5200](https://github.com/kubb-labs/kubb/pull/5200), [`bcbf1e4`](https://github.com/kubb-labs/kubb/commit/bcbf1e4dbf4d8ea5938e45594d976f8d0327ddc2))
- Ship the code that the CLI, Kubb Studio, and the bundler plugin share once, inside `@kubb/core`, where each package used to bundle its own copy. `@kubb/core` gets two internal entries for it, `@kubb/core/internal` and `@kubb/core/internal/terminal`. They are not a public API and can change in any release. ([#5247](https://github.com/kubb-labs/kubb/pull/5247), [`97435df`](https://github.com/kubb-labs/kubb/commit/97435df3d211ddc048933336caffc8edd925e525))
- Installing `kubb` now takes about 13 MB on disk in place of 27 MB. ([#5230](https://github.com/kubb-labs/kubb/pull/5230), [`fdf0486`](https://github.com/kubb-labs/kubb/commit/fdf04867f4bb969fbbb94abef5268aaf8b2aab2f))
  
  - The packages ship minified JavaScript with source maps that hold no source text. Function and class names are kept, so a stack trace still names its frames. Run Node with `--enable-source-maps` to get the original file and line.
  - Pure JavaScript dependencies, such as `js-yaml`, `gunshi`, `@clack/prompts`, and `@readme/openapi-parser`, are bundled into each package and no longer installed next to it.
  - `kubb generate --watch` uses Node's `fs.watch` in place of `chokidar`.
  - `@kubb/studio` and `@kubb/build` call `fetch` directly, and `ofetch` is removed.
  - `pretty-ms` is removed. Durations print as before.
- Cut the install size of `kubb` from about 10 MB to about 6.4 MB. ([#5241](https://github.com/kubb-labs/kubb/pull/5241), [`f841bae`](https://github.com/kubb-labs/kubb/commit/f841bae0c669f235e97564fe232b92b66dfd6ae9))
  
  - **Parser.** `@kubb/core` bundles the `yuku` parser once, without its WebAssembly build, and exports it as `@kubb/core/parser`. The native binary is an optional dependency of `@kubb/core`. On a platform without one, which is anything but macOS, Linux, or Windows on x64 or arm64, install `@yuku-toolchain/wasm`.
  - **Bundler plugin.** `unplugin-kubb` bundles `unplugin`, so it installs 10 packages in place of 17.
  - **Source maps.** The source maps no longer map the code of bundled libraries. A stack trace still resolves Kubb's own code to its file and line. A frame inside a bundled library keeps its function name and shows its position in the built file.
- The Kubb CLI refuses to run on Node.js 26.0.0 to 26.15.0. These versions have CVE-2026-143945, a `JSON.parse` flaw that can run remote code from a crafted spec. ([#5191](https://github.com/kubb-labs/kubb/pull/5191), [`1681660`](https://github.com/kubb-labs/kubb/commit/1681660f6bacd0cdce7ecf01c4b986bb70de2e25))
  
  - Update to Node.js 26.15.1 or later. Node.js 24 is not affected.

### @kubb/core

#### Breaking Changes

- Kubb writes the barrel files itself, as an output step of `@kubb/core`. `@kubb/plugin-barrel` is removed. ([#5203](https://github.com/kubb-labs/kubb/pull/5203), [`7040f0c`](https://github.com/kubb-labs/kubb/commit/7040f0c1bddb96bb6802c1e9a41156766e9816d0))
  
  - `output.barrel` on `defineConfig` and on each plugin works as before. No plugin is needed.
  - `@kubb/plugin-barrel` has no v6 release. Kubb skips a `pluginBarrel()` of Kubb 5 in `plugins`, so one config works on Kubb 5 and Kubb 6. Once you are on Kubb 6, remove it and uninstall the package.
  - A generation started with `createKubb` from `@kubb/core`, without `defineConfig`, now writes barrels too. Before, it wrote them only with `pluginBarrel()` in `plugins`.
  - `defineConfig` no longer adds `pluginBarrel()` to `plugins`, and `kubb` and `unplugin-kubb` no longer depend on `@kubb/plugin-barrel`.
  - `BarrelType`, `BarrelConfig`, and `PluginBarrelConfig` are exported from `@kubb/core`.
  - `Kubb.ConfigOptionsRegistry` and `Kubb.PluginOptionsRegistry` are removed. `output.barrel` is part of the config and plugin types.
- `createKubb` takes one config or an array of them, and is the one way to run Kubb from code. ([#5228](https://github.com/kubb-labs/kubb/pull/5228), [`ef1e461`](https://github.com/kubb-labs/kubb/commit/ef1e461f0bf65edc086f5a5d1ae2a848170f571a))
  
  - Remove `Kubb.generate` and the `GenerateRun` type. `@kubb/core` exports `Kubb` as a type only, so replace `new Kubb(config)` too.
  - Read `events` and call `cancel()` on the instance, for one config and for an array.
  - `createKubb` from `kubb` adds the `defineConfig` defaults. To run plugins without an adapter, import it from `@kubb/core`.
  
  ```diff
  - for await (const { success } of Kubb.generate(configs, { signal, only: 0 })) {}
  + import { createKubb } from 'kubb'
  + for await (const { success } of createKubb(configs, { signal }).generate({ only: 0 })) {}
  ```
- Remove four helpers from `kubb/kit`: `assertPluginOption`, `assertValidConfig`, `assertTree`, and `snapshotTree`. No official plugin uses them. ([#5224](https://github.com/kubb-labs/kubb/pull/5224), [`1c1e11c`](https://github.com/kubb-labs/kubb/commit/1c1e11c989e9e05eaab4ede838613fcea29e83b7))
  
  - To refuse an option value in a plugin, throw a `Diagnostics.Error` with the code `KUBB_INVALID_PLUGIN_OPTIONS`.
  - `Diagnostics.code.invalidTree` is removed too, because only `assertTree` reported `KUBB_INVALID_TREE`.
- Remove `provides` and `requires` from `kubb-extension.json`, and the `ExtensionManifestCapability` type. ([#5195](https://github.com/kubb-labs/kubb/pull/5195), [`795ed45`](https://github.com/kubb-labs/kubb/commit/795ed456e853360348a9066217e32a6e5e2ac3c9))
  
  - Kubb ignores both fields in an existing manifest. Use `dependencies` for a plugin that must be in the config.
  - `kubb init` and `kubb add` no longer check for a plugin that provides `types`. Without one, `kubb generate` fails. The official client, query, and MCP plugins name the plugins to add, and a custom plugin that calls `ctx.from('types')` reports that `types` is missing.
  - `provides` in the parts a plugin returns from `setup` still works.
- Use `undefined` for a value that is not there, and keep `null` for a value that is `null` on purpose. ([#5238](https://github.com/kubb-labs/kubb/pull/5238), [`ea10061`](https://github.com/kubb-labs/kubb/commit/ea1006110e929b1a8b1be3a24853da66f9cbfea3))
  
  These return or hold `undefined` where they had `null`:
  
  - `@kubb/core`: `ResolvedPluginOptions.group`, `resolver.default.banner()` and `footer()`, `resolver.default.options()` and `ctx.from().options()`, `FinalizeContext.adapter`, `GenerateResult.input` and `document`, `RefName.import`. An adapter can leave `document` out of its `parse` result. A successful `CommandResult` has no `error` key.
  - `@kubb/ast`: `ast.schema.narrow()`, `ast.ref.getName()`, `SchemaNode.name`, `InputMeta.baseURL`, and the File and Code node fields such as `banner`, `footer`, `export` and `root`. `ContentNode.keysToOmit` is left out when there is nothing to omit.
  - `@kubb/kit`: `childName()`, and the `parentName` and `prefix` options no longer take `null`.
  - `@kubb/schema-json`: `Refs.resolve()`, `resolveNode()`, `resolveMergedNode()` and `deref()`.
  - `@kubb/renderer-jsx`: the `File`, `Code`, `Const`, `Function` and `Type` props no longer take `null`. `kubb-file` has no `id` prop.
  - `@kubb/studio`: the `@kubb/studio/protocol` types use `x?: T`, and the runner leaves a key out where it sent `undefined`. `GenerateInput.config` is optional.
  
  ```diff
  - if (resolver.default.options(node, { options }) === null) return
  + if (resolver.default.options(node, { options }) === undefined) return
  ```
  
  Fixes:
  
  - A `default: null` on a schema that is not nullable is no longer replaced by the default of its `$ref` target or `allOf` member.
  - A request or response body with `schema: false` is typed `never`.
  - `integerType: undefined` keeps the `'bigint'` default, and a plugin option set to `undefined` keeps its default.
  - The `at:` line of a diagnostic at the root of the spec is printed again in the agent layout.
  - Two union members that differ only by an unset name are deduped.
  - `kubb studio build` accepts a reply where Kubb Studio sends `null` for an optional field.
  - The runner no longer lets an `undefined` option value from Kubb Studio overwrite the option on disk.
  - `<Schema>` renders its children when the printer returns an empty string.
  - `kubb init` no longer fails on a `package.json` without a `scripts` object.
- The plugin contract lives in `@kubb/core`. `defineExtension` from `@kubb/core` and from `kubb/kit` take the same `setup`, and core runs the templates. ([#5205](https://github.com/kubb-labs/kubb/pull/5205), [`608fc32`](https://github.com/kubb-labs/kubb/commit/608fc32f2c03e58e01962f4b3e1c50dacd839bf0))
  
  - `@kubb/core` exports what `@kubb/kit` defined before: `Resolver`, `createResolver`, `defineResolver`, `toFilePath`, `PluginParts`, `Template`, `TemplateContext`, `TemplateKind`, `PrinterContext`, `PrinterFactory`, `ProvideName`, `FileOptions`, `FileTarget`, `From`, `FromResolver`, `RefName`, `ResolveOptionsContext`, and the resolver types. `kubb/kit` still exports them, so imports from `kubb/kit` keep working.
  - `@kubb/core` also exports `TemplateNode`, `TemplateOf`, `TemplateResult`, `TemplateRenderer`, `ResolverOf`, `ResolverFor`, and `FinalizeContext`.
  - `PluginType` from `@kubb/core` takes the resolver and the printer as its fourth and fifth type argument, like the one from `kubb/kit`.
  - `setup` of a plugin defined with `@kubb/core` returns `PluginParts`: `options`, `resolver`, `macros`, `printer`, `templates`, `provides`, `files`, and `finalize`. The `visitor` part is removed. Use `templates`.
  - `PluginSetupResult`, `PluginVisitor`, `PluginVisitNode`, and `PluginVisitContext` are removed from `@kubb/core`. Use `PluginParts`, `Template`, `TemplateNode['Schema'] | TemplateNode['Operation']`, and `TemplateContext`.
  - `KitSetupContext` is removed. Use `KubbPluginSetupContext`.
  - `KitVisitContext` is removed. Use `TemplateContext`, or `FinalizeContext` for the second argument of `finalize`.
  - `setup` can return `files` alone. Before, it also needed `options`, `templates`, or `finalize`.
  - `finalize` gets the full template context, with `resolver`, `options`, `from`, `file`, and `printer`. Its `options` are the plugin's options before the `override` rules.
  - `PrinterContext` is the `TemplateContext` without `printer`, so a printer factory can also read `file`.
  - A plugin definition takes `renderer`, which turns what a template returned into files. `defineExtension` from `kubb/kit` sets the JSX renderer. A plugin defined with `@kubb/core` alone returns `FileNode`s from its templates.
  - `Kubb.ProvideRegistry` is declared by `@kubb/core`. Augment it as before.
  - The `kubb:sharedSchemas` key of `Kubb.MemoRegistry` is removed. Kubb no longer keeps the shared schemas in `ctx.memo`.
- A plugin adds files in one way: it returns them. A template returns them from `render`, and a plugin returns them from `finalize`. ([#5202](https://github.com/kubb-labs/kubb/pull/5202), [`a33985b`](https://github.com/kubb-labs/kubb/commit/a33985b353c25918c5c4f229291455fcf9af81ed))
  
  - Remove `ctx.addFile()`, `ctx.upsertFile()`, and `ctx.dispatch()` from the plugin, printer, and template contexts. `ctx.getFile()` stays.
  - Remove the `processOutput` option of `kubb.generate()` and `Kubb.generate()`. Kubb always runs its own output passes.
  
  ```diff [template.ts]
    render(node, ctx) {
  -   await ctx.upsertFile(createFile(node))
  +   return createFile(node)
    }
  ```
- Listen to a generation with `kubb.on` or `run.on`. They replace `Hookable` and the `hooks` option. ([#5201](https://github.com/kubb-labs/kubb/pull/5201), [`bde6791`](https://github.com/kubb-labs/kubb/commit/bde6791725d6a074b398aec5abe3bc77c956fec2))
  
  - Add `run.on(type, listener)` for `kubb:plugins:start`, `kubb:plugins:done`, and `kubb:file:processed`. The generation waits for each listener.
  - Add `kubb.on(type, listener)`, which listens to the run of a `createKubb` instance. That run is `options.run`, or one the instance makes.
  - Remove `Hookable`, `KubbHooks`, `Kubb.KubbHooksRegistry`, `kubb.hooks`, and the `hooks` option of `createKubb`, `Kubb.generate`, `createBuild`, `connectRunner`, `serveRunner`, and `generateModule` of `unplugin-kubb`.
  - Remove the types `KubbPluginsStartContext`, `KubbPluginsDoneContext`, and `KubbFileProcessedContext`. Use `RunListenerPayloads`, such as `RunListenerPayloads['kubb:plugins:done']`.
  - Add `onRun` to `connectRunner` and `serveRunner`, called with each run before it starts.
  
  ```diff [generate.ts]
  - const hooks = new Hookable<KubbHooks>()
  - hooks.hook('kubb:plugins:done', onDone)
  - createKubb(config, { hooks, run })
  + run.on('kubb:plugins:done', onDone)
  + createKubb(config, { run })
  ```
- Tighten `kubb-extension.json`: ([#5195](https://github.com/kubb-labs/kubb/pull/5195), [`795ed45`](https://github.com/kubb-labs/kubb/commit/795ed456e853360348a9066217e32a6e5e2ac3c9))
  
  - Check that `compatibility.kubb` and `compatibility.node` are semver ranges. A value such as `latest` now makes the manifest invalid. Before, `kubb add` refused the extension on every Kubb version.
  - Remove `media`, which nothing showed, from the manifest and from an extension's `meta`. Kubb ignores it in an existing manifest.

#### Features

- Cut the install size of `kubb` from about 10 MB to about 6.4 MB. ([#5241](https://github.com/kubb-labs/kubb/pull/5241), [`f841bae`](https://github.com/kubb-labs/kubb/commit/f841bae0c669f235e97564fe232b92b66dfd6ae9))
  
  - **Parser.** `@kubb/core` bundles the `yuku` parser once, without its WebAssembly build, and exports it as `@kubb/core/parser`. The native binary is an optional dependency of `@kubb/core`. On a platform without one, which is anything but macOS, Linux, or Windows on x64 or arm64, install `@yuku-toolchain/wasm`.
  - **Bundler plugin.** `unplugin-kubb` bundles `unplugin`, so it installs 10 packages in place of 17.
  - **Source maps.** The source maps no longer map the code of bundled libraries. A stack trace still resolves Kubb's own code to its file and line. A frame inside a bundled library keeps its function name and shows its position in the built file.

#### Bug Fixes

- Accept `undefined` for optional options when your project turns on TypeScript's `exactOptionalPropertyTypes`. ([#5219](https://github.com/kubb-labs/kubb/pull/5219), [`6335909`](https://github.com/kubb-labs/kubb/commit/6335909d9a0b2a19e51c9b0ccda17f9ee8f133e5))
  
  Before, a config such as `{ output: { path: './src/gen', clean: undefined } }` failed to typecheck with that flag. The same goes for plugin and adapter options, `defineExtension`, `ctx.file()`, JSX props such as `<Origin pointer>`, and the AST nodes a plugin builds. Projects without the flag see no difference.
- Name casing is about three times faster. `camelCase` and `pascalCase` now read ASCII text in one pass, and the names they return are the same. Generation of the GitHub REST API spec takes about 0.2 s less. ([#5235](https://github.com/kubb-labs/kubb/pull/5235), [`38336fc`](https://github.com/kubb-labs/kubb/commit/38336fcddba22bea4f7ffd514c6ac8031f08a9f7))
- Inlining shared types and values into the files that import them is about 13% faster. The caches it reads on every name are now keyed by the text itself, not by a longer key built from it, so a long fragment is no longer copied and hashed on each lookup. The files it writes are the same. ([#5244](https://github.com/kubb-labs/kubb/pull/5244), [`fa3fcc5`](https://github.com/kubb-labs/kubb/commit/fa3fcc507ded06291978ae29842ffdd4b79dc739))
- `@kubb/core` no longer depends on `jiti`. Only `@kubb/cli`, `@kubb/studio`, and `unplugin-kubb`, which load a `kubb.config.ts`, install it. This takes about 1.7 MB off an install of `@kubb/core`, `@kubb/adapter-oas`, `@kubb/kit`, `@kubb/schema-json`, or `@kubb/build` without `kubb`. ([#5256](https://github.com/kubb-labs/kubb/pull/5256), [`666e5a0`](https://github.com/kubb-labs/kubb/commit/666e5a01111a5962704b1032b642a7d20b2a2696))
- Add `placeholder` and `multiline` to the option entries of `kubb-extension.json`. ([#5198](https://github.com/kubb-labs/kubb/pull/5198), [`b6c8c2b`](https://github.com/kubb-labs/kubb/commit/b6c8c2bdaa51d334139a8231cea71f508a37fa9b))
  
  - `placeholder` is an example that Kubb Studio shows in an empty `text`, `number`, or `list` field.
  - `multiline` gives a `text` option a field for several lines, such as a file banner.
  
  ```diff
  -  { "key": "banner", "path": ["output", "banner"], "label": "Banner", "type": "text" }
  +  { "key": "banner", "path": ["output", "banner"], "label": "Banner", "type": "text", "placeholder": "/* eslint-disable */", "multiline": true }
  ```
- The template context is typed with the normalized plugin, which is what the build passes at runtime. ([#5240](https://github.com/kubb-labs/kubb/pull/5240), [`acbba14`](https://github.com/kubb-labs/kubb/commit/acbba1445409c8c8bf7f4450f1f7e501a3d37baf))
  
  - `ctx.plugin` is a `NormalizedPlugin`, so it includes `dependencies` and the normalized `options`.
  - `ctx.options` includes `output`, `include`, `exclude`, and `override`.
  - `ctx.getPlugin` and `ctx.requirePlugin` return a `NormalizedPlugin`.
  
  Code that reads these members works as before. A `TemplateContext` built by hand, such as a test fixture, must pass the normalized shape.
- Add `Diagnostics.errors`, which returns the problems that fail a generation. The `kubb` command now starts through the `@kubb/cli` launcher, so both packages share one Node.js version check and print errors the same way. ([#5200](https://github.com/kubb-labs/kubb/pull/5200), [`bcbf1e4`](https://github.com/kubb-labs/kubb/commit/bcbf1e4dbf4d8ea5938e45594d976f8d0327ddc2))
- Ship the code that the CLI, Kubb Studio, and the bundler plugin share once, inside `@kubb/core`, where each package used to bundle its own copy. `@kubb/core` gets two internal entries for it, `@kubb/core/internal` and `@kubb/core/internal/terminal`. They are not a public API and can change in any release. ([#5247](https://github.com/kubb-labs/kubb/pull/5247), [`97435df`](https://github.com/kubb-labs/kubb/commit/97435df3d211ddc048933336caffc8edd925e525))
- Installing `kubb` now takes about 13 MB on disk in place of 27 MB. ([#5230](https://github.com/kubb-labs/kubb/pull/5230), [`fdf0486`](https://github.com/kubb-labs/kubb/commit/fdf04867f4bb969fbbb94abef5268aaf8b2aab2f))
  
  - The packages ship minified JavaScript with source maps that hold no source text. Function and class names are kept, so a stack trace still names its frames. Run Node with `--enable-source-maps` to get the original file and line.
  - Pure JavaScript dependencies, such as `js-yaml`, `gunshi`, `@clack/prompts`, and `@readme/openapi-parser`, are bundled into each package and no longer installed next to it.
  - `kubb generate --watch` uses Node's `fs.watch` in place of `chokidar`.
  - `@kubb/studio` and `@kubb/build` call `fetch` directly, and `ofetch` is removed.
  - `pretty-ms` is removed. Durations print as before.
- `Diagnostics` and `Url` are plain objects, no longer classes with only static members. Calls such as `Diagnostics.report()`, `new Diagnostics.Error()`, and `Url.toPath()` work as before. ([#5234](https://github.com/kubb-labs/kubb/pull/5234), [`0fc4963`](https://github.com/kubb-labs/kubb/commit/0fc496391ca6fe3dad06b858ebae78e536a1d0aa))
  
  - `ResolvedPluginOptions` is a `type`, no longer an `interface`, so it can no longer be extended by declaration merging.
  - `getPlugin`, `requirePlugin`, `getResolver`, and `from` on the template and setup contexts are typed as function properties. Taking them off the context, as in `render(node, { getResolver })`, passes the `unbound-method` lint rule.

### @kubb/kit

#### Breaking Changes

- Remove four helpers from `kubb/kit`: `assertPluginOption`, `assertValidConfig`, `assertTree`, and `snapshotTree`. No official plugin uses them. ([#5224](https://github.com/kubb-labs/kubb/pull/5224), [`1c1e11c`](https://github.com/kubb-labs/kubb/commit/1c1e11c989e9e05eaab4ede838613fcea29e83b7))
  
  - To refuse an option value in a plugin, throw a `Diagnostics.Error` with the code `KUBB_INVALID_PLUGIN_OPTIONS`.
  - `Diagnostics.code.invalidTree` is removed too, because only `assertTree` reported `KUBB_INVALID_TREE`.
- Remove `provides` and `requires` from `kubb-extension.json`, and the `ExtensionManifestCapability` type. ([#5195](https://github.com/kubb-labs/kubb/pull/5195), [`795ed45`](https://github.com/kubb-labs/kubb/commit/795ed456e853360348a9066217e32a6e5e2ac3c9))
  
  - Kubb ignores both fields in an existing manifest. Use `dependencies` for a plugin that must be in the config.
  - `kubb init` and `kubb add` no longer check for a plugin that provides `types`. Without one, `kubb generate` fails. The official client, query, and MCP plugins name the plugins to add, and a custom plugin that calls `ctx.from('types')` reports that `types` is missing.
  - `provides` in the parts a plugin returns from `setup` still works.
- Use `undefined` for a value that is not there, and keep `null` for a value that is `null` on purpose. ([#5238](https://github.com/kubb-labs/kubb/pull/5238), [`ea10061`](https://github.com/kubb-labs/kubb/commit/ea1006110e929b1a8b1be3a24853da66f9cbfea3))
  
  These return or hold `undefined` where they had `null`:
  
  - `@kubb/core`: `ResolvedPluginOptions.group`, `resolver.default.banner()` and `footer()`, `resolver.default.options()` and `ctx.from().options()`, `FinalizeContext.adapter`, `GenerateResult.input` and `document`, `RefName.import`. An adapter can leave `document` out of its `parse` result. A successful `CommandResult` has no `error` key.
  - `@kubb/ast`: `ast.schema.narrow()`, `ast.ref.getName()`, `SchemaNode.name`, `InputMeta.baseURL`, and the File and Code node fields such as `banner`, `footer`, `export` and `root`. `ContentNode.keysToOmit` is left out when there is nothing to omit.
  - `@kubb/kit`: `childName()`, and the `parentName` and `prefix` options no longer take `null`.
  - `@kubb/schema-json`: `Refs.resolve()`, `resolveNode()`, `resolveMergedNode()` and `deref()`.
  - `@kubb/renderer-jsx`: the `File`, `Code`, `Const`, `Function` and `Type` props no longer take `null`. `kubb-file` has no `id` prop.
  - `@kubb/studio`: the `@kubb/studio/protocol` types use `x?: T`, and the runner leaves a key out where it sent `undefined`. `GenerateInput.config` is optional.
  
  ```diff
  - if (resolver.default.options(node, { options }) === null) return
  + if (resolver.default.options(node, { options }) === undefined) return
  ```
  
  Fixes:
  
  - A `default: null` on a schema that is not nullable is no longer replaced by the default of its `$ref` target or `allOf` member.
  - A request or response body with `schema: false` is typed `never`.
  - `integerType: undefined` keeps the `'bigint'` default, and a plugin option set to `undefined` keeps its default.
  - The `at:` line of a diagnostic at the root of the spec is printed again in the agent layout.
  - Two union members that differ only by an unset name are deduped.
  - `kubb studio build` accepts a reply where Kubb Studio sends `null` for an optional field.
  - The runner no longer lets an `undefined` option value from Kubb Studio overwrite the option on disk.
  - `<Schema>` renders its children when the printer returns an empty string.
  - `kubb init` no longer fails on a `package.json` without a `scripts` object.
- The plugin contract lives in `@kubb/core`. `defineExtension` from `@kubb/core` and from `kubb/kit` take the same `setup`, and core runs the templates. ([#5205](https://github.com/kubb-labs/kubb/pull/5205), [`608fc32`](https://github.com/kubb-labs/kubb/commit/608fc32f2c03e58e01962f4b3e1c50dacd839bf0))
  
  - `@kubb/core` exports what `@kubb/kit` defined before: `Resolver`, `createResolver`, `defineResolver`, `toFilePath`, `PluginParts`, `Template`, `TemplateContext`, `TemplateKind`, `PrinterContext`, `PrinterFactory`, `ProvideName`, `FileOptions`, `FileTarget`, `From`, `FromResolver`, `RefName`, `ResolveOptionsContext`, and the resolver types. `kubb/kit` still exports them, so imports from `kubb/kit` keep working.
  - `@kubb/core` also exports `TemplateNode`, `TemplateOf`, `TemplateResult`, `TemplateRenderer`, `ResolverOf`, `ResolverFor`, and `FinalizeContext`.
  - `PluginType` from `@kubb/core` takes the resolver and the printer as its fourth and fifth type argument, like the one from `kubb/kit`.
  - `setup` of a plugin defined with `@kubb/core` returns `PluginParts`: `options`, `resolver`, `macros`, `printer`, `templates`, `provides`, `files`, and `finalize`. The `visitor` part is removed. Use `templates`.
  - `PluginSetupResult`, `PluginVisitor`, `PluginVisitNode`, and `PluginVisitContext` are removed from `@kubb/core`. Use `PluginParts`, `Template`, `TemplateNode['Schema'] | TemplateNode['Operation']`, and `TemplateContext`.
  - `KitSetupContext` is removed. Use `KubbPluginSetupContext`.
  - `KitVisitContext` is removed. Use `TemplateContext`, or `FinalizeContext` for the second argument of `finalize`.
  - `setup` can return `files` alone. Before, it also needed `options`, `templates`, or `finalize`.
  - `finalize` gets the full template context, with `resolver`, `options`, `from`, `file`, and `printer`. Its `options` are the plugin's options before the `override` rules.
  - `PrinterContext` is the `TemplateContext` without `printer`, so a printer factory can also read `file`.
  - A plugin definition takes `renderer`, which turns what a template returned into files. `defineExtension` from `kubb/kit` sets the JSX renderer. A plugin defined with `@kubb/core` alone returns `FileNode`s from its templates.
  - `Kubb.ProvideRegistry` is declared by `@kubb/core`. Augment it as before.
  - The `kubb:sharedSchemas` key of `Kubb.MemoRegistry` is removed. Kubb no longer keeps the shared schemas in `ctx.memo`.
- A plugin adds files in one way: it returns them. A template returns them from `render`, and a plugin returns them from `finalize`. ([#5202](https://github.com/kubb-labs/kubb/pull/5202), [`a33985b`](https://github.com/kubb-labs/kubb/commit/a33985b353c25918c5c4f229291455fcf9af81ed))
  
  - Remove `ctx.addFile()`, `ctx.upsertFile()`, and `ctx.dispatch()` from the plugin, printer, and template contexts. `ctx.getFile()` stays.
  - Remove the `processOutput` option of `kubb.generate()` and `Kubb.generate()`. Kubb always runs its own output passes.
  
  ```diff [template.ts]
    render(node, ctx) {
  -   await ctx.upsertFile(createFile(node))
  +   return createFile(node)
    }
  ```
- Listen to a generation with `kubb.on` or `run.on`. They replace `Hookable` and the `hooks` option. ([#5201](https://github.com/kubb-labs/kubb/pull/5201), [`bde6791`](https://github.com/kubb-labs/kubb/commit/bde6791725d6a074b398aec5abe3bc77c956fec2))
  
  - Add `run.on(type, listener)` for `kubb:plugins:start`, `kubb:plugins:done`, and `kubb:file:processed`. The generation waits for each listener.
  - Add `kubb.on(type, listener)`, which listens to the run of a `createKubb` instance. That run is `options.run`, or one the instance makes.
  - Remove `Hookable`, `KubbHooks`, `Kubb.KubbHooksRegistry`, `kubb.hooks`, and the `hooks` option of `createKubb`, `Kubb.generate`, `createBuild`, `connectRunner`, `serveRunner`, and `generateModule` of `unplugin-kubb`.
  - Remove the types `KubbPluginsStartContext`, `KubbPluginsDoneContext`, and `KubbFileProcessedContext`. Use `RunListenerPayloads`, such as `RunListenerPayloads['kubb:plugins:done']`.
  - Add `onRun` to `connectRunner` and `serveRunner`, called with each run before it starts.
  
  ```diff [generate.ts]
  - const hooks = new Hookable<KubbHooks>()
  - hooks.hook('kubb:plugins:done', onDone)
  - createKubb(config, { hooks, run })
  + run.on('kubb:plugins:done', onDone)
  + createKubb(config, { run })
  ```
- Remove `memo.create` from `kubb/kit`. `memo(store, key, compute)` is unchanged, and the store is now a plain `Map`, a `WeakMap`, or the new `BoundedMap`: ([#5258](https://github.com/kubb-labs/kubb/pull/5258), [`e2c9f41`](https://github.com/kubb-labs/kubb/commit/e2c9f4142649e4f6320253ea29c4ef01f8b52862))
  
  | Before                         | After                  |
  | ------------------------------ | ---------------------- |
  | `memo.create()`                | `new Map()`            |
  | `memo.create({ weak: true })`  | `new WeakMap()`        |
  | `memo.create({ max: 1000 })`   | `new BoundedMap(1000)` |

#### Features

- Add `renderTemplate` in `kubb/kit/testing`, which renders one template in a test without a spec file. It works in any test runner. ([#5227](https://github.com/kubb-labs/kubb/pull/5227), [`8f8c4f4`](https://github.com/kubb-labs/kubb/commit/8f8c4f438ef3c74eb36e0277501ed88c3ccea5d4))
  
  ```ts
  const { files } = await renderTemplate(schemaTemplate, { schemas: [pet], resolver })
  ```

#### Bug Fixes

- Accept `undefined` for optional options when your project turns on TypeScript's `exactOptionalPropertyTypes`. ([#5219](https://github.com/kubb-labs/kubb/pull/5219), [`6335909`](https://github.com/kubb-labs/kubb/commit/6335909d9a0b2a19e51c9b0ccda17f9ee8f133e5))
  
  Before, a config such as `{ output: { path: './src/gen', clean: undefined } }` failed to typecheck with that flag. The same goes for plugin and adapter options, `defineExtension`, `ctx.file()`, JSX props such as `<Origin pointer>`, and the AST nodes a plugin builds. Projects without the flag see no difference.
- Name casing is about three times faster. `camelCase` and `pascalCase` now read ASCII text in one pass, and the names they return are the same. Generation of the GitHub REST API spec takes about 0.2 s less. ([#5235](https://github.com/kubb-labs/kubb/pull/5235), [`38336fc`](https://github.com/kubb-labs/kubb/commit/38336fcddba22bea4f7ffd514c6ac8031f08a9f7))
- Installing `kubb` now takes about 13 MB on disk in place of 27 MB. ([#5230](https://github.com/kubb-labs/kubb/pull/5230), [`fdf0486`](https://github.com/kubb-labs/kubb/commit/fdf04867f4bb969fbbb94abef5268aaf8b2aab2f))
  
  - The packages ship minified JavaScript with source maps that hold no source text. Function and class names are kept, so a stack trace still names its frames. Run Node with `--enable-source-maps` to get the original file and line.
  - Pure JavaScript dependencies, such as `js-yaml`, `gunshi`, `@clack/prompts`, and `@readme/openapi-parser`, are bundled into each package and no longer installed next to it.
  - `kubb generate --watch` uses Node's `fs.watch` in place of `chokidar`.
  - `@kubb/studio` and `@kubb/build` call `fetch` directly, and `ofetch` is removed.
  - `pretty-ms` is removed. Durations print as before.
- `Diagnostics` and `Url` are plain objects, no longer classes with only static members. Calls such as `Diagnostics.report()`, `new Diagnostics.Error()`, and `Url.toPath()` work as before. ([#5234](https://github.com/kubb-labs/kubb/pull/5234), [`0fc4963`](https://github.com/kubb-labs/kubb/commit/0fc496391ca6fe3dad06b858ebae78e536a1d0aa))
  
  - `ResolvedPluginOptions` is a `type`, no longer an `interface`, so it can no longer be extended by declaration merging.
  - `getPlugin`, `requirePlugin`, `getResolver`, and `from` on the template and setup contexts are typed as function properties. Taking them off the context, as in `render(node, { getResolver })`, passes the `unbound-method` lint rule.
- Diagnostics for a JSON spec are placed about four times faster. Kubb parsed a JSON spec a second time with the YAML parser to find the line and column of each diagnostic. It now reads the JSON text directly, which takes about 0.2 s less on the GitHub REST API spec. YAML specs are located as before. ([#5237](https://github.com/kubb-labs/kubb/pull/5237), [`6b16853`](https://github.com/kubb-labs/kubb/commit/6b168534534dfe48b8fbc915605178139bb0bdb0))
- Update `js-yaml` to 5.6.2. A double-quoted YAML string keeps the empty lines after an escaped line break. ([#5196](https://github.com/kubb-labs/kubb/pull/5196), [`6a076bb`](https://github.com/kubb-labs/kubb/commit/6a076bb2740445990dbf603dda999e304c4c439c))

### @kubb/renderer-jsx

#### Breaking Changes

- Use `undefined` for a value that is not there, and keep `null` for a value that is `null` on purpose. ([#5238](https://github.com/kubb-labs/kubb/pull/5238), [`ea10061`](https://github.com/kubb-labs/kubb/commit/ea1006110e929b1a8b1be3a24853da66f9cbfea3))
  
  These return or hold `undefined` where they had `null`:
  
  - `@kubb/core`: `ResolvedPluginOptions.group`, `resolver.default.banner()` and `footer()`, `resolver.default.options()` and `ctx.from().options()`, `FinalizeContext.adapter`, `GenerateResult.input` and `document`, `RefName.import`. An adapter can leave `document` out of its `parse` result. A successful `CommandResult` has no `error` key.
  - `@kubb/ast`: `ast.schema.narrow()`, `ast.ref.getName()`, `SchemaNode.name`, `InputMeta.baseURL`, and the File and Code node fields such as `banner`, `footer`, `export` and `root`. `ContentNode.keysToOmit` is left out when there is nothing to omit.
  - `@kubb/kit`: `childName()`, and the `parentName` and `prefix` options no longer take `null`.
  - `@kubb/schema-json`: `Refs.resolve()`, `resolveNode()`, `resolveMergedNode()` and `deref()`.
  - `@kubb/renderer-jsx`: the `File`, `Code`, `Const`, `Function` and `Type` props no longer take `null`. `kubb-file` has no `id` prop.
  - `@kubb/studio`: the `@kubb/studio/protocol` types use `x?: T`, and the runner leaves a key out where it sent `undefined`. `GenerateInput.config` is optional.
  
  ```diff
  - if (resolver.default.options(node, { options }) === null) return
  + if (resolver.default.options(node, { options }) === undefined) return
  ```
  
  Fixes:
  
  - A `default: null` on a schema that is not nullable is no longer replaced by the default of its `$ref` target or `allOf` member.
  - A request or response body with `schema: false` is typed `never`.
  - `integerType: undefined` keeps the `'bigint'` default, and a plugin option set to `undefined` keeps its default.
  - The `at:` line of a diagnostic at the root of the spec is printed again in the agent layout.
  - Two union members that differ only by an unset name are deduped.
  - `kubb studio build` accepts a reply where Kubb Studio sends `null` for an optional field.
  - The runner no longer lets an `undefined` option value from Kubb Studio overwrite the option on disk.
  - `<Schema>` renders its children when the printer returns an empty string.
  - `kubb init` no longer fails on a `package.json` without a `scripts` object.

#### Bug Fixes

- Accept `undefined` for optional options when your project turns on TypeScript's `exactOptionalPropertyTypes`. ([#5219](https://github.com/kubb-labs/kubb/pull/5219), [`6335909`](https://github.com/kubb-labs/kubb/commit/6335909d9a0b2a19e51c9b0ccda17f9ee8f133e5))
  
  Before, a config such as `{ output: { path: './src/gen', clean: undefined } }` failed to typecheck with that flag. The same goes for plugin and adapter options, `defineExtension`, `ctx.file()`, JSX props such as `<Origin pointer>`, and the AST nodes a plugin builds. Projects without the flag see no difference.
- Install `@kubb/ast` as a dependency of `@kubb/renderer-jsx` instead of a peer dependency. ([#5193](https://github.com/kubb-labs/kubb/pull/5193), [`9fc66e1`](https://github.com/kubb-labs/kubb/commit/9fc66e1268779c7f80284cb56488eaeecf53c9a2))
  
  An npm upgrade from v5 kept the old `@kubb/renderer-jsx` in place, and `kubb generate` failed with `Cannot find module '@kubb/renderer-jsx'`. Yarn Plug'n'Play projects no longer need to add `@kubb/ast` themselves.

### @kubb/sandbox

#### Bug Fixes

- Accept `undefined` for optional options when your project turns on TypeScript's `exactOptionalPropertyTypes`. ([#5219](https://github.com/kubb-labs/kubb/pull/5219), [`6335909`](https://github.com/kubb-labs/kubb/commit/6335909d9a0b2a19e51c9b0ccda17f9ee8f133e5))
  
  Before, a config such as `{ output: { path: './src/gen', clean: undefined } }` failed to typecheck with that flag. The same goes for plugin and adapter options, `defineExtension`, `ctx.file()`, JSX props such as `<Origin pointer>`, and the AST nodes a plugin builds. Projects without the flag see no difference.

### @kubb/schema-json

#### Breaking Changes

- Use `undefined` for a value that is not there, and keep `null` for a value that is `null` on purpose. ([#5238](https://github.com/kubb-labs/kubb/pull/5238), [`ea10061`](https://github.com/kubb-labs/kubb/commit/ea1006110e929b1a8b1be3a24853da66f9cbfea3))
  
  These return or hold `undefined` where they had `null`:
  
  - `@kubb/core`: `ResolvedPluginOptions.group`, `resolver.default.banner()` and `footer()`, `resolver.default.options()` and `ctx.from().options()`, `FinalizeContext.adapter`, `GenerateResult.input` and `document`, `RefName.import`. An adapter can leave `document` out of its `parse` result. A successful `CommandResult` has no `error` key.
  - `@kubb/ast`: `ast.schema.narrow()`, `ast.ref.getName()`, `SchemaNode.name`, `InputMeta.baseURL`, and the File and Code node fields such as `banner`, `footer`, `export` and `root`. `ContentNode.keysToOmit` is left out when there is nothing to omit.
  - `@kubb/kit`: `childName()`, and the `parentName` and `prefix` options no longer take `null`.
  - `@kubb/schema-json`: `Refs.resolve()`, `resolveNode()`, `resolveMergedNode()` and `deref()`.
  - `@kubb/renderer-jsx`: the `File`, `Code`, `Const`, `Function` and `Type` props no longer take `null`. `kubb-file` has no `id` prop.
  - `@kubb/studio`: the `@kubb/studio/protocol` types use `x?: T`, and the runner leaves a key out where it sent `undefined`. `GenerateInput.config` is optional.
  
  ```diff
  - if (resolver.default.options(node, { options }) === null) return
  + if (resolver.default.options(node, { options }) === undefined) return
  ```
  
  Fixes:
  
  - A `default: null` on a schema that is not nullable is no longer replaced by the default of its `$ref` target or `allOf` member.
  - A request or response body with `schema: false` is typed `never`.
  - `integerType: undefined` keeps the `'bigint'` default, and a plugin option set to `undefined` keeps its default.
  - The `at:` line of a diagnostic at the root of the spec is printed again in the agent layout.
  - Two union members that differ only by an unset name are deduped.
  - `kubb studio build` accepts a reply where Kubb Studio sends `null` for an optional field.
  - The runner no longer lets an `undefined` option value from Kubb Studio overwrite the option on disk.
  - `<Schema>` renders its children when the printer returns an empty string.
  - `kubb init` no longer fails on a `package.json` without a `scripts` object.

#### Bug Fixes

- Accept `undefined` for optional options when your project turns on TypeScript's `exactOptionalPropertyTypes`. ([#5219](https://github.com/kubb-labs/kubb/pull/5219), [`6335909`](https://github.com/kubb-labs/kubb/commit/6335909d9a0b2a19e51c9b0ccda17f9ee8f133e5))
  
  Before, a config such as `{ output: { path: './src/gen', clean: undefined } }` failed to typecheck with that flag. The same goes for plugin and adapter options, `defineExtension`, `ctx.file()`, JSX props such as `<Origin pointer>`, and the AST nodes a plugin builds. Projects without the flag see no difference.
- Export `isSchema` and `readMembers`. `isSchema` tells a schema or `$ref` object from a JSON Schema boolean. `readMembers` lists the object members of an `allOf`, `oneOf` or `anyOf`. ([#5240](https://github.com/kubb-labs/kubb/pull/5240), [`acbba14`](https://github.com/kubb-labs/kubb/commit/acbba1445409c8c8bf7f4450f1f7e501a3d37baf))

### @kubb/studio

#### Breaking Changes

- Use `undefined` for a value that is not there, and keep `null` for a value that is `null` on purpose. ([#5238](https://github.com/kubb-labs/kubb/pull/5238), [`ea10061`](https://github.com/kubb-labs/kubb/commit/ea1006110e929b1a8b1be3a24853da66f9cbfea3))
  
  These return or hold `undefined` where they had `null`:
  
  - `@kubb/core`: `ResolvedPluginOptions.group`, `resolver.default.banner()` and `footer()`, `resolver.default.options()` and `ctx.from().options()`, `FinalizeContext.adapter`, `GenerateResult.input` and `document`, `RefName.import`. An adapter can leave `document` out of its `parse` result. A successful `CommandResult` has no `error` key.
  - `@kubb/ast`: `ast.schema.narrow()`, `ast.ref.getName()`, `SchemaNode.name`, `InputMeta.baseURL`, and the File and Code node fields such as `banner`, `footer`, `export` and `root`. `ContentNode.keysToOmit` is left out when there is nothing to omit.
  - `@kubb/kit`: `childName()`, and the `parentName` and `prefix` options no longer take `null`.
  - `@kubb/schema-json`: `Refs.resolve()`, `resolveNode()`, `resolveMergedNode()` and `deref()`.
  - `@kubb/renderer-jsx`: the `File`, `Code`, `Const`, `Function` and `Type` props no longer take `null`. `kubb-file` has no `id` prop.
  - `@kubb/studio`: the `@kubb/studio/protocol` types use `x?: T`, and the runner leaves a key out where it sent `undefined`. `GenerateInput.config` is optional.
  
  ```diff
  - if (resolver.default.options(node, { options }) === null) return
  + if (resolver.default.options(node, { options }) === undefined) return
  ```
  
  Fixes:
  
  - A `default: null` on a schema that is not nullable is no longer replaced by the default of its `$ref` target or `allOf` member.
  - A request or response body with `schema: false` is typed `never`.
  - `integerType: undefined` keeps the `'bigint'` default, and a plugin option set to `undefined` keeps its default.
  - The `at:` line of a diagnostic at the root of the spec is printed again in the agent layout.
  - Two union members that differ only by an unset name are deduped.
  - `kubb studio build` accepts a reply where Kubb Studio sends `null` for an optional field.
  - The runner no longer lets an `undefined` option value from Kubb Studio overwrite the option on disk.
  - `<Schema>` renders its children when the printer returns an empty string.
  - `kubb init` no longer fails on a `package.json` without a `scripts` object.
- Listen to a generation with `kubb.on` or `run.on`. They replace `Hookable` and the `hooks` option. ([#5201](https://github.com/kubb-labs/kubb/pull/5201), [`bde6791`](https://github.com/kubb-labs/kubb/commit/bde6791725d6a074b398aec5abe3bc77c956fec2))
  
  - Add `run.on(type, listener)` for `kubb:plugins:start`, `kubb:plugins:done`, and `kubb:file:processed`. The generation waits for each listener.
  - Add `kubb.on(type, listener)`, which listens to the run of a `createKubb` instance. That run is `options.run`, or one the instance makes.
  - Remove `Hookable`, `KubbHooks`, `Kubb.KubbHooksRegistry`, `kubb.hooks`, and the `hooks` option of `createKubb`, `Kubb.generate`, `createBuild`, `connectRunner`, `serveRunner`, and `generateModule` of `unplugin-kubb`.
  - Remove the types `KubbPluginsStartContext`, `KubbPluginsDoneContext`, and `KubbFileProcessedContext`. Use `RunListenerPayloads`, such as `RunListenerPayloads['kubb:plugins:done']`.
  - Add `onRun` to `connectRunner` and `serveRunner`, called with each run before it starts.
  
  ```diff [generate.ts]
  - const hooks = new Hookable<KubbHooks>()
  - hooks.hook('kubb:plugins:done', onDone)
  - createKubb(config, { hooks, run })
  + run.on('kubb:plugins:done', onDone)
  + createKubb(config, { run })
  ```

#### Features

- A runner key now holds an ML-DSA-65 key next to its Ed25519 key. A runner that pairs sends both public keys, and signs the connect challenge and each token refresh with both, so a signature stays safe if Ed25519 is broken by a quantum computer. `getRunnerPostQuantumPublicKey`, `signRunnerPayloadPostQuantum`, and `verifyRunnerPostQuantumSignature` are new exports. A runner paired before this keeps its Ed25519 key until it pairs again, and a Studio that does not know the new fields ignores them. ([#5251](https://github.com/kubb-labs/kubb/pull/5251), [`f0d32e9`](https://github.com/kubb-labs/kubb/commit/f0d32e9817e6d8ec929213646eb3f1b4825278dc))

#### Bug Fixes

- Accept `undefined` for optional options when your project turns on TypeScript's `exactOptionalPropertyTypes`. ([#5219](https://github.com/kubb-labs/kubb/pull/5219), [`6335909`](https://github.com/kubb-labs/kubb/commit/6335909d9a0b2a19e51c9b0ccda17f9ee8f133e5))
  
  Before, a config such as `{ output: { path: './src/gen', clean: undefined } }` failed to typecheck with that flag. The same goes for plugin and adapter options, `defineExtension`, `ctx.file()`, JSX props such as `<Origin pointer>`, and the AST nodes a plugin builds. Projects without the flag see no difference.
- `@kubb/core` no longer depends on `jiti`. Only `@kubb/cli`, `@kubb/studio`, and `unplugin-kubb`, which load a `kubb.config.ts`, install it. This takes about 1.7 MB off an install of `@kubb/core`, `@kubb/adapter-oas`, `@kubb/kit`, `@kubb/schema-json`, or `@kubb/build` without `kubb`. ([#5256](https://github.com/kubb-labs/kubb/pull/5256), [`666e5a0`](https://github.com/kubb-labs/kubb/commit/666e5a01111a5962704b1032b642a7d20b2a2696))
- Ship the code that the CLI, Kubb Studio, and the bundler plugin share once, inside `@kubb/core`, where each package used to bundle its own copy. `@kubb/core` gets two internal entries for it, `@kubb/core/internal` and `@kubb/core/internal/terminal`. They are not a public API and can change in any release. ([#5247](https://github.com/kubb-labs/kubb/pull/5247), [`97435df`](https://github.com/kubb-labs/kubb/commit/97435df3d211ddc048933336caffc8edd925e525))
- Installing `kubb` now takes about 13 MB on disk in place of 27 MB. ([#5230](https://github.com/kubb-labs/kubb/pull/5230), [`fdf0486`](https://github.com/kubb-labs/kubb/commit/fdf04867f4bb969fbbb94abef5268aaf8b2aab2f))
  
  - The packages ship minified JavaScript with source maps that hold no source text. Function and class names are kept, so a stack trace still names its frames. Run Node with `--enable-source-maps` to get the original file and line.
  - Pure JavaScript dependencies, such as `js-yaml`, `gunshi`, `@clack/prompts`, and `@readme/openapi-parser`, are bundled into each package and no longer installed next to it.
  - `kubb generate --watch` uses Node's `fs.watch` in place of `chokidar`.
  - `@kubb/studio` and `@kubb/build` call `fetch` directly, and `ofetch` is removed.
  - `pretty-ms` is removed. Durations print as before.
- Cut the install size of `kubb` from about 10 MB to about 6.4 MB. ([#5241](https://github.com/kubb-labs/kubb/pull/5241), [`f841bae`](https://github.com/kubb-labs/kubb/commit/f841bae0c669f235e97564fe232b92b66dfd6ae9))
  
  - **Parser.** `@kubb/core` bundles the `yuku` parser once, without its WebAssembly build, and exports it as `@kubb/core/parser`. The native binary is an optional dependency of `@kubb/core`. On a platform without one, which is anything but macOS, Linux, or Windows on x64 or arm64, install `@yuku-toolchain/wasm`.
  - **Bundler plugin.** `unplugin-kubb` bundles `unplugin`, so it installs 10 packages in place of 17.
  - **Source maps.** The source maps no longer map the code of bundled libraries. A stack trace still resolves Kubb's own code to its file and line. A frame inside a bundled library keeps its function name and shows its position in the built file.
- `@napi-rs/keyring` is now an optional peer dependency of `@kubb/studio`, which takes about 2.9 MB off every `kubb` install. To keep the Studio token in the system keychain, install `@napi-rs/keyring` next to `kubb` and pair again. Without it, the token stays in the credential file in `KUBB_HOME`, and `kubb studio` prints a tip after pairing. ([#5252](https://github.com/kubb-labs/kubb/pull/5252), [`63803cb`](https://github.com/kubb-labs/kubb/commit/63803cb84c76407323fdf7d7d5d91a609718eacf))
- Keep the Kubb Studio token in the system keychain, next to the runner key: macOS Keychain, Windows Credential Manager, or Secret Service on Linux. Without a keychain, such as in Docker or over SSH, the token stays in `credentials.json`, which only its owner can now read on macOS and Linux. A token from an older version moves to the keychain the next time it is renewed. ([#5232](https://github.com/kubb-labs/kubb/pull/5232), [`e69a137`](https://github.com/kubb-labs/kubb/commit/e69a137311f986c8c38b8234a5644efd4f521ba2))
- The file fingerprints that `kubb studio build` and a Studio runner send are now the full SHA-256 of each file, not 64 bits of its SHA-1. Two different files can no longer be made to share a fingerprint and show as unchanged. The first build after the upgrade lists every file as modified, because Studio compares it with fingerprints from the older version. ([#5250](https://github.com/kubb-labs/kubb/pull/5250), [`4605b3f`](https://github.com/kubb-labs/kubb/commit/4605b3f072086fbd4488042fe122edd409b1019d))
- Export `loadModule`, the loader the CLI reads `kubb.config.ts` with. The Docker runner loads its config through it, so a config loads the same way under `kubb generate` and in Studio. ([#5249](https://github.com/kubb-labs/kubb/pull/5249), [`df96f3a`](https://github.com/kubb-labs/kubb/commit/df96f3aa8c20056f7e4f9d4667155252d247d0f9))
- Say what went wrong when `kubb studio push` gets no answer from Studio. ([#5192](https://github.com/kubb-labs/kubb/pull/5192), [`d665b9b`](https://github.com/kubb-labs/kubb/commit/d665b9b549bb42ca5bcec558132ab1a36d28a1df))
  
  - It reports `KUBB_INPUT_REQUEST_FAILED` with a fix. Before, it was `KUBB_UNKNOWN`, which asks you to report a crash.
  - The message says that the push timed out, or names the network error.

### kubb

#### Breaking Changes

- Kubb writes the barrel files itself, as an output step of `@kubb/core`. `@kubb/plugin-barrel` is removed. ([#5203](https://github.com/kubb-labs/kubb/pull/5203), [`7040f0c`](https://github.com/kubb-labs/kubb/commit/7040f0c1bddb96bb6802c1e9a41156766e9816d0))
  
  - `output.barrel` on `defineConfig` and on each plugin works as before. No plugin is needed.
  - `@kubb/plugin-barrel` has no v6 release. Kubb skips a `pluginBarrel()` of Kubb 5 in `plugins`, so one config works on Kubb 5 and Kubb 6. Once you are on Kubb 6, remove it and uninstall the package.
  - A generation started with `createKubb` from `@kubb/core`, without `defineConfig`, now writes barrels too. Before, it wrote them only with `pluginBarrel()` in `plugins`.
  - `defineConfig` no longer adds `pluginBarrel()` to `plugins`, and `kubb` and `unplugin-kubb` no longer depend on `@kubb/plugin-barrel`.
  - `BarrelType`, `BarrelConfig`, and `PluginBarrelConfig` are exported from `@kubb/core`.
  - `Kubb.ConfigOptionsRegistry` and `Kubb.PluginOptionsRegistry` are removed. `output.barrel` is part of the config and plugin types.
- The plugin contract lives in `@kubb/core`. `defineExtension` from `@kubb/core` and from `kubb/kit` take the same `setup`, and core runs the templates. ([#5205](https://github.com/kubb-labs/kubb/pull/5205), [`608fc32`](https://github.com/kubb-labs/kubb/commit/608fc32f2c03e58e01962f4b3e1c50dacd839bf0))
  
  - `@kubb/core` exports what `@kubb/kit` defined before: `Resolver`, `createResolver`, `defineResolver`, `toFilePath`, `PluginParts`, `Template`, `TemplateContext`, `TemplateKind`, `PrinterContext`, `PrinterFactory`, `ProvideName`, `FileOptions`, `FileTarget`, `From`, `FromResolver`, `RefName`, `ResolveOptionsContext`, and the resolver types. `kubb/kit` still exports them, so imports from `kubb/kit` keep working.
  - `@kubb/core` also exports `TemplateNode`, `TemplateOf`, `TemplateResult`, `TemplateRenderer`, `ResolverOf`, `ResolverFor`, and `FinalizeContext`.
  - `PluginType` from `@kubb/core` takes the resolver and the printer as its fourth and fifth type argument, like the one from `kubb/kit`.
  - `setup` of a plugin defined with `@kubb/core` returns `PluginParts`: `options`, `resolver`, `macros`, `printer`, `templates`, `provides`, `files`, and `finalize`. The `visitor` part is removed. Use `templates`.
  - `PluginSetupResult`, `PluginVisitor`, `PluginVisitNode`, and `PluginVisitContext` are removed from `@kubb/core`. Use `PluginParts`, `Template`, `TemplateNode['Schema'] | TemplateNode['Operation']`, and `TemplateContext`.
  - `KitSetupContext` is removed. Use `KubbPluginSetupContext`.
  - `KitVisitContext` is removed. Use `TemplateContext`, or `FinalizeContext` for the second argument of `finalize`.
  - `setup` can return `files` alone. Before, it also needed `options`, `templates`, or `finalize`.
  - `finalize` gets the full template context, with `resolver`, `options`, `from`, `file`, and `printer`. Its `options` are the plugin's options before the `override` rules.
  - `PrinterContext` is the `TemplateContext` without `printer`, so a printer factory can also read `file`.
  - A plugin definition takes `renderer`, which turns what a template returned into files. `defineExtension` from `kubb/kit` sets the JSX renderer. A plugin defined with `@kubb/core` alone returns `FileNode`s from its templates.
  - `Kubb.ProvideRegistry` is declared by `@kubb/core`. Augment it as before.
  - The `kubb:sharedSchemas` key of `Kubb.MemoRegistry` is removed. Kubb no longer keeps the shared schemas in `ctx.memo`.

#### Features

- `createKubb` takes one config or an array of them, and is the one way to run Kubb from code. ([#5228](https://github.com/kubb-labs/kubb/pull/5228), [`ef1e461`](https://github.com/kubb-labs/kubb/commit/ef1e461f0bf65edc086f5a5d1ae2a848170f571a))
  
  - Remove `Kubb.generate` and the `GenerateRun` type. `@kubb/core` exports `Kubb` as a type only, so replace `new Kubb(config)` too.
  - Read `events` and call `cancel()` on the instance, for one config and for an array.
  - `createKubb` from `kubb` adds the `defineConfig` defaults. To run plugins without an adapter, import it from `@kubb/core`.
  
  ```diff
  - for await (const { success } of Kubb.generate(configs, { signal, only: 0 })) {}
  + import { createKubb } from 'kubb'
  + for await (const { success } of createKubb(configs, { signal }).generate({ only: 0 })) {}
  ```
- Cut the install size of `kubb` from about 10 MB to about 6.4 MB. ([#5241](https://github.com/kubb-labs/kubb/pull/5241), [`f841bae`](https://github.com/kubb-labs/kubb/commit/f841bae0c669f235e97564fe232b92b66dfd6ae9))
  
  - **Parser.** `@kubb/core` bundles the `yuku` parser once, without its WebAssembly build, and exports it as `@kubb/core/parser`. The native binary is an optional dependency of `@kubb/core`. On a platform without one, which is anything but macOS, Linux, or Windows on x64 or arm64, install `@yuku-toolchain/wasm`.
  - **Bundler plugin.** `unplugin-kubb` bundles `unplugin`, so it installs 10 packages in place of 17.
  - **Source maps.** The source maps no longer map the code of bundled libraries. A stack trace still resolves Kubb's own code to its file and line. A frame inside a bundled library keeps its function name and shows its position in the built file.
- Add `renderTemplate` in `kubb/kit/testing`, which renders one template in a test without a spec file. It works in any test runner. ([#5227](https://github.com/kubb-labs/kubb/pull/5227), [`8f8c4f4`](https://github.com/kubb-labs/kubb/commit/8f8c4f438ef3c74eb36e0277501ed88c3ccea5d4))
  
  ```ts
  const { files } = await renderTemplate(schemaTemplate, { schemas: [pet], resolver })
  ```

#### Bug Fixes

- Add `Diagnostics.errors`, which returns the problems that fail a generation. The `kubb` command now starts through the `@kubb/cli` launcher, so both packages share one Node.js version check and print errors the same way. ([#5200](https://github.com/kubb-labs/kubb/pull/5200), [`bcbf1e4`](https://github.com/kubb-labs/kubb/commit/bcbf1e4dbf4d8ea5938e45594d976f8d0327ddc2))
- Ship the code that the CLI, Kubb Studio, and the bundler plugin share once, inside `@kubb/core`, where each package used to bundle its own copy. `@kubb/core` gets two internal entries for it, `@kubb/core/internal` and `@kubb/core/internal/terminal`. They are not a public API and can change in any release. ([#5247](https://github.com/kubb-labs/kubb/pull/5247), [`97435df`](https://github.com/kubb-labs/kubb/commit/97435df3d211ddc048933336caffc8edd925e525))
- Installing `kubb` now takes about 13 MB on disk in place of 27 MB. ([#5230](https://github.com/kubb-labs/kubb/pull/5230), [`fdf0486`](https://github.com/kubb-labs/kubb/commit/fdf04867f4bb969fbbb94abef5268aaf8b2aab2f))
  
  - The packages ship minified JavaScript with source maps that hold no source text. Function and class names are kept, so a stack trace still names its frames. Run Node with `--enable-source-maps` to get the original file and line.
  - Pure JavaScript dependencies, such as `js-yaml`, `gunshi`, `@clack/prompts`, and `@readme/openapi-parser`, are bundled into each package and no longer installed next to it.
  - `kubb generate --watch` uses Node's `fs.watch` in place of `chokidar`.
  - `@kubb/studio` and `@kubb/build` call `fetch` directly, and `ofetch` is removed.
  - `pretty-ms` is removed. Durations print as before.
- `@napi-rs/keyring` is now an optional peer dependency of `@kubb/studio`, which takes about 2.9 MB off every `kubb` install. To keep the Studio token in the system keychain, install `@napi-rs/keyring` next to `kubb` and pair again. Without it, the token stays in the credential file in `KUBB_HOME`, and `kubb studio` prints a tip after pairing. ([#5252](https://github.com/kubb-labs/kubb/pull/5252), [`63803cb`](https://github.com/kubb-labs/kubb/commit/63803cb84c76407323fdf7d7d5d91a609718eacf))
- The Kubb CLI refuses to run on Node.js 26.0.0 to 26.15.0. These versions have CVE-2026-143945, a `JSON.parse` flaw that can run remote code from a crafted spec. ([#5191](https://github.com/kubb-labs/kubb/pull/5191), [`1681660`](https://github.com/kubb-labs/kubb/commit/1681660f6bacd0cdce7ecf01c4b986bb70de2e25))
  
  - Update to Node.js 26.15.1 or later. Node.js 24 is not affected.
- Keep the Kubb Studio token in the system keychain, next to the runner key: macOS Keychain, Windows Credential Manager, or Secret Service on Linux. Without a keychain, such as in Docker or over SSH, the token stays in `credentials.json`, which only its owner can now read on macOS and Linux. A token from an older version moves to the keychain the next time it is renewed. ([#5232](https://github.com/kubb-labs/kubb/pull/5232), [`e69a137`](https://github.com/kubb-labs/kubb/commit/e69a137311f986c8c38b8234a5644efd4f521ba2))

### unplugin-kubb

#### Breaking Changes

- Kubb writes the barrel files itself, as an output step of `@kubb/core`. `@kubb/plugin-barrel` is removed. ([#5203](https://github.com/kubb-labs/kubb/pull/5203), [`7040f0c`](https://github.com/kubb-labs/kubb/commit/7040f0c1bddb96bb6802c1e9a41156766e9816d0))
  
  - `output.barrel` on `defineConfig` and on each plugin works as before. No plugin is needed.
  - `@kubb/plugin-barrel` has no v6 release. Kubb skips a `pluginBarrel()` of Kubb 5 in `plugins`, so one config works on Kubb 5 and Kubb 6. Once you are on Kubb 6, remove it and uninstall the package.
  - A generation started with `createKubb` from `@kubb/core`, without `defineConfig`, now writes barrels too. Before, it wrote them only with `pluginBarrel()` in `plugins`.
  - `defineConfig` no longer adds `pluginBarrel()` to `plugins`, and `kubb` and `unplugin-kubb` no longer depend on `@kubb/plugin-barrel`.
  - `BarrelType`, `BarrelConfig`, and `PluginBarrelConfig` are exported from `@kubb/core`.
  - `Kubb.ConfigOptionsRegistry` and `Kubb.PluginOptionsRegistry` are removed. `output.barrel` is part of the config and plugin types.
- Listen to a generation with `kubb.on` or `run.on`. They replace `Hookable` and the `hooks` option. ([#5201](https://github.com/kubb-labs/kubb/pull/5201), [`bde6791`](https://github.com/kubb-labs/kubb/commit/bde6791725d6a074b398aec5abe3bc77c956fec2))
  
  - Add `run.on(type, listener)` for `kubb:plugins:start`, `kubb:plugins:done`, and `kubb:file:processed`. The generation waits for each listener.
  - Add `kubb.on(type, listener)`, which listens to the run of a `createKubb` instance. That run is `options.run`, or one the instance makes.
  - Remove `Hookable`, `KubbHooks`, `Kubb.KubbHooksRegistry`, `kubb.hooks`, and the `hooks` option of `createKubb`, `Kubb.generate`, `createBuild`, `connectRunner`, `serveRunner`, and `generateModule` of `unplugin-kubb`.
  - Remove the types `KubbPluginsStartContext`, `KubbPluginsDoneContext`, and `KubbFileProcessedContext`. Use `RunListenerPayloads`, such as `RunListenerPayloads['kubb:plugins:done']`.
  - Add `onRun` to `connectRunner` and `serveRunner`, called with each run before it starts.
  
  ```diff [generate.ts]
  - const hooks = new Hookable<KubbHooks>()
  - hooks.hook('kubb:plugins:done', onDone)
  - createKubb(config, { hooks, run })
  + run.on('kubb:plugins:done', onDone)
  + createKubb(config, { run })
  ```

#### Features

- The Vite plugin, the Astro integration, and the Nuxt module generate when the dev server starts, so `kubb generate` no longer has to run first. The Nuxt module now generates once before the builds of `nuxt build` and `nuxt dev` start, not in the client build. ([#5257](https://github.com/kubb-labs/kubb/pull/5257), [`e5079f7`](https://github.com/kubb-labs/kubb/commit/e5079f70b9e0bbe356fccbf9057c71a19e1b17e7))
  
  A spec can be imported from Nitro code, such as `server/api`.
  
  The module works with Nuxt 5 and Nitro 3, and `@nuxt/kit` 5 is in its peer range.

#### Bug Fixes

- Accept `undefined` for optional options when your project turns on TypeScript's `exactOptionalPropertyTypes`. ([#5219](https://github.com/kubb-labs/kubb/pull/5219), [`6335909`](https://github.com/kubb-labs/kubb/commit/6335909d9a0b2a19e51c9b0ccda17f9ee8f133e5))
  
  Before, a config such as `{ output: { path: './src/gen', clean: undefined } }` failed to typecheck with that flag. The same goes for plugin and adapter options, `defineExtension`, `ctx.file()`, JSX props such as `<Origin pointer>`, and the AST nodes a plugin builds. Projects without the flag see no difference.
- `@kubb/core` no longer depends on `jiti`. Only `@kubb/cli`, `@kubb/studio`, and `unplugin-kubb`, which load a `kubb.config.ts`, install it. This takes about 1.7 MB off an install of `@kubb/core`, `@kubb/adapter-oas`, `@kubb/kit`, `@kubb/schema-json`, or `@kubb/build` without `kubb`. ([#5256](https://github.com/kubb-labs/kubb/pull/5256), [`666e5a0`](https://github.com/kubb-labs/kubb/commit/666e5a01111a5962704b1032b642a7d20b2a2696))
- Use `undefined` for a value that is not there, and keep `null` for a value that is `null` on purpose. ([#5238](https://github.com/kubb-labs/kubb/pull/5238), [`ea10061`](https://github.com/kubb-labs/kubb/commit/ea1006110e929b1a8b1be3a24853da66f9cbfea3))
  
  These return or hold `undefined` where they had `null`:
  
  - `@kubb/core`: `ResolvedPluginOptions.group`, `resolver.default.banner()` and `footer()`, `resolver.default.options()` and `ctx.from().options()`, `FinalizeContext.adapter`, `GenerateResult.input` and `document`, `RefName.import`. An adapter can leave `document` out of its `parse` result. A successful `CommandResult` has no `error` key.
  - `@kubb/ast`: `ast.schema.narrow()`, `ast.ref.getName()`, `SchemaNode.name`, `InputMeta.baseURL`, and the File and Code node fields such as `banner`, `footer`, `export` and `root`. `ContentNode.keysToOmit` is left out when there is nothing to omit.
  - `@kubb/kit`: `childName()`, and the `parentName` and `prefix` options no longer take `null`.
  - `@kubb/schema-json`: `Refs.resolve()`, `resolveNode()`, `resolveMergedNode()` and `deref()`.
  - `@kubb/renderer-jsx`: the `File`, `Code`, `Const`, `Function` and `Type` props no longer take `null`. `kubb-file` has no `id` prop.
  - `@kubb/studio`: the `@kubb/studio/protocol` types use `x?: T`, and the runner leaves a key out where it sent `undefined`. `GenerateInput.config` is optional.
  
  ```diff
  - if (resolver.default.options(node, { options }) === null) return
  + if (resolver.default.options(node, { options }) === undefined) return
  ```
  
  Fixes:
  
  - A `default: null` on a schema that is not nullable is no longer replaced by the default of its `$ref` target or `allOf` member.
  - A request or response body with `schema: false` is typed `never`.
  - `integerType: undefined` keeps the `'bigint'` default, and a plugin option set to `undefined` keeps its default.
  - The `at:` line of a diagnostic at the root of the spec is printed again in the agent layout.
  - Two union members that differ only by an unset name are deduped.
  - `kubb studio build` accepts a reply where Kubb Studio sends `null` for an optional field.
  - The runner no longer lets an `undefined` option value from Kubb Studio overwrite the option on disk.
  - `<Schema>` renders its children when the printer returns an empty string.
  - `kubb init` no longer fails on a `package.json` without a `scripts` object.
- Ship the code that the CLI, Kubb Studio, and the bundler plugin share once, inside `@kubb/core`, where each package used to bundle its own copy. `@kubb/core` gets two internal entries for it, `@kubb/core/internal` and `@kubb/core/internal/terminal`. They are not a public API and can change in any release. ([#5247](https://github.com/kubb-labs/kubb/pull/5247), [`97435df`](https://github.com/kubb-labs/kubb/commit/97435df3d211ddc048933336caffc8edd925e525))
- Cut the install size of `kubb` from about 10 MB to about 6.4 MB. ([#5241](https://github.com/kubb-labs/kubb/pull/5241), [`f841bae`](https://github.com/kubb-labs/kubb/commit/f841bae0c669f235e97564fe232b92b66dfd6ae9))
  
  - **Parser.** `@kubb/core` bundles the `yuku` parser once, without its WebAssembly build, and exports it as `@kubb/core/parser`. The native binary is an optional dependency of `@kubb/core`. On a platform without one, which is anything but macOS, Linux, or Windows on x64 or arm64, install `@yuku-toolchain/wasm`.
  - **Bundler plugin.** `unplugin-kubb` bundles `unplugin`, so it installs 10 packages in place of 17.
  - **Source maps.** The source maps no longer map the code of bundled libraries. A stack trace still resolves Kubb's own code to its file and line. A frame inside a bundled library keeps its function name and shows its position in the built file.
- Three internal files are gone from the `dist` folder of `unplugin-kubb`, and one file in `@kubb/adapter-oas` has a kebab-case name. No export of `package.json` changes. ([#5207](https://github.com/kubb-labs/kubb/pull/5207), [`3b18b83`](https://github.com/kubb-labs/kubb/commit/3b18b83639fe532584895c345ece0ff2d9561bfe))
  
  - `unplugin-kubb`: `generateModule`, `stripTypes`, and `unpluginFactory` no longer have a file of their own. Import `generateModule` and `unpluginFactory` from `unplugin-kubb`. `stripTypes` was never public.
  - `@kubb/adapter-oas`: `validateWorker.js` is now `validate-worker.js`.
  
  This only matters when you import a file by its path inside `dist`.
- Fixes for the build tool plugins: ([#5254](https://github.com/kubb-labs/kubb/pull/5254), [`261b123`](https://github.com/kubb-labs/kubb/commit/261b123268e72308c51f5abe07fca70797273ded))
  
  - The Nuxt module loads an imported `*.openapi.yaml` spec in the Vue server build and in `nuxt dev`. Before, the import failed the server build with a parse error.
  - The Nuxt module looks for `kubb.config.ts` from the root of the Nuxt app, not from the folder `nuxt` runs in. The new `cwd` option sets that folder for the other plugins.
  - In watch mode, a change to a file an imported spec refers to with `$ref` reloads the module.
  - A `kubb.config.ts` that failed to load is loaded again on the next build, so a fixed config no longer needs a restart.
  - A failed generation reports `Generation failed`, not `Build Error` or `Build failed`.
  - The Astro integration adds its plugin with `updateConfig`.
  - `@rspack/core` is an optional peer dependency.

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v6.0.0-beta.2 — Dec 30, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Correct the JSDoc that editors show for `@kubb/kit`, `@kubb/core` and `defineConfig`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - `ctx.from(...).resolver.name()` shows the real shape of `import`: `{ names: [{ name }], path }`.
  - `code` no longer asks for a `root` on the imports of a file that a template returns.
  - `group.name` says that `type: 'path'` passes the full URL path.
- Run on every Node.js version from 24 on. Kubb stopped on Node.js 25, and on 24.0 to 24.10. ([#5188](https://github.com/kubb-labs/kubb/pull/5188), [`7bfe5c4`](https://github.com/kubb-labs/kubb/commit/7bfe5c49c250fa1608313403fa8dc19a5c369eab))
  
  ```diff [package.json]
  - "engines": { "node": "^24.11.0 || >=26.0.0" }
  + "engines": { "node": ">=24" }
  ```

### @kubb/ast

#### Bug Fixes

- Run on every Node.js version from 24 on. Kubb stopped on Node.js 25, and on 24.0 to 24.10. ([#5188](https://github.com/kubb-labs/kubb/pull/5188), [`7bfe5c4`](https://github.com/kubb-labs/kubb/commit/7bfe5c49c250fa1608313403fa8dc19a5c369eab))
  
  ```diff [package.json]
  - "engines": { "node": "^24.11.0 || >=26.0.0" }
  + "engines": { "node": ">=24" }
  ```

### @kubb/build

#### Bug Fixes

- Run on every Node.js version from 24 on. Kubb stopped on Node.js 25, and on 24.0 to 24.10. ([#5188](https://github.com/kubb-labs/kubb/pull/5188), [`7bfe5c4`](https://github.com/kubb-labs/kubb/commit/7bfe5c49c250fa1608313403fa8dc19a5c369eab))
  
  ```diff [package.json]
  - "engines": { "node": "^24.11.0 || >=26.0.0" }
  + "engines": { "node": ">=24" }
  ```

### @kubb/cli

#### Features

- Exit with code `3` when an extension is installed but one of its runtime libraries is not. ([#5181](https://github.com/kubb-labs/kubb/pull/5181), [`1090dc5`](https://github.com/kubb-labs/kubb/commit/1090dc578f48750d2eb614697bf6ef981289d86d))
  
  - `kubb add`, `kubb update`, and `kubb init` used code `1`, the same as for a failed install.

#### Bug Fixes

- Fix the lines through the mascot in the CLI banner in terminals with extra line spacing, such as Apple Terminal. The mascot keeps its size. ([#5186](https://github.com/kubb-labs/kubb/pull/5186), [`5e32fa7`](https://github.com/kubb-labs/kubb/commit/5e32fa760a8fe66b8fcd8d4db7e0a21800476f53))
- Run on every Node.js version from 24 on. Kubb stopped on Node.js 25, and on 24.0 to 24.10. ([#5188](https://github.com/kubb-labs/kubb/pull/5188), [`7bfe5c4`](https://github.com/kubb-labs/kubb/commit/7bfe5c49c250fa1608313403fa8dc19a5c369eab))
  
  ```diff [package.json]
  - "engines": { "node": "^24.11.0 || >=26.0.0" }
  + "engines": { "node": ">=24" }
  ```
- Leave a folder without a `package.json` as it is when you run `kubb init --dry-run`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
- Exit with `130` on Ctrl+C while a spinner shows. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - A script no longer reads a canceled run as a finished one. Kubb exited with `0` before.
- Send no string value of a plugin option in telemetry. Each one is now `"string"`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - One-word values, such as `output.path: 'types'`, were sent as written, so a name you chose could leave your machine.
- Drop "regenerate" from the `kubb update --help` description, since the command only installs. Run `kubb generate` after it. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
- Print the right next step when `kubb validate` cannot start. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  ```diff
  - next: fix the spec, then run `kubb validate` again
  + next: fix the config, then run `kubb validate` again
  ```
  
  - Without `@kubb/adapter-oas`, it says to install that package.

### @kubb/core

#### Breaking Changes

- Remove the update notice from the diagnostics. Only the CLI used it, and it still prints the notice. ([#5176](https://github.com/kubb-labs/kubb/pull/5176), [`4a77271`](https://github.com/kubb-labs/kubb/commit/4a77271bc33e09f81d1cb05ea12904ec0b401cfd))
  
  - Remove `Diagnostics.update()`, `Diagnostics.isUpdate()`, the `UpdateDiagnostic` type, and `KUBB_UPDATE_AVAILABLE`.
  - To upgrade, delete the code that checks for them.

#### Bug Fixes

- Keep a file that exists when a template adds one at the same path with `ctx.addFile()`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - The new file replaced it before, so code from an earlier plugin got lost.
- Start no further command after a run is canceled between two `output.postGenerate` commands. ([#5188](https://github.com/kubb-labs/kubb/pull/5188), [`7bfe5c4`](https://github.com/kubb-labs/kubb/commit/7bfe5c49c250fa1608313403fa8dc19a5c369eab))
  
  - On Node.js 24.0 to 24.11 and 25, the next command still started, and was then stopped.
- Print valid TypeScript for `<Function.Arrow export default>`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  ```diff
  - export default const double = (n: number) => n * 2
  + const double = (n: number) => n * 2
  + export default double
  ```
- Match the `why:` line of five diagnostics to what raises them. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - `KUBB_CONFIG_FAILED` names a `--config` path that does not exist.
  - `KUBB_INPUT_UNREACHABLE` names the extension registry. A `$ref` URL that fails reports `KUBB_REF_NOT_FOUND`.
  - `KUBB_DEPRECATED`, `KUBB_MODULE_NOT_FOUND` and `KUBB_REGISTRY_FAILED` describe their real trigger.
- Report `KUBB_GIT_INPUT_FAILED` when Kubb cannot create the temporary folder for a git `input`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - Under `--permission`, the message names the folder and the missing `--allow-fs-write` flag. It was a `KUBB_UNKNOWN` before.
- Correct the JSDoc that editors show for `@kubb/kit`, `@kubb/core` and `defineConfig`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - `ctx.from(...).resolver.name()` shows the real shape of `import`: `{ names: [{ name }], path }`.
  - `code` no longer asks for a `root` on the imports of a file that a template returns.
  - `group.name` says that `type: 'path'` passes the full URL path.
- Cover a package that is not installed in the `why:` line of `KUBB_MISSING_DEPENDENCY`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - A missing `@kubb/build` or `@kubb/studio` blamed the `dependencies` of a plugin before.
- Run on every Node.js version from 24 on. Kubb stopped on Node.js 25, and on 24.0 to 24.10. ([#5188](https://github.com/kubb-labs/kubb/pull/5188), [`7bfe5c4`](https://github.com/kubb-labs/kubb/commit/7bfe5c49c250fa1608313403fa8dc19a5c369eab))
  
  ```diff [package.json]
  - "engines": { "node": "^24.11.0 || >=26.0.0" }
  + "engines": { "node": ">=24" }
  ```
- Report `KUBB_POST_GENERATE_FAILED` when Node.js refuses to start an `output.postGenerate` command. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - Under `--permission`, the message names the missing `--allow-child-process` flag. It was a `KUBB_UNKNOWN` before.
  - A refused formatter or linter reports `KUBB_FORMAT_FAILED` or `KUBB_LINT_FAILED`.
- Stop with `KUBB_INVALID_CONFIG` for a config that still sets `security`, `parsers`, or `storage`, which Kubb 6 removed. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - Kubb ignored them before. Without `security`, it read files and hosts that Kubb 5 refused.
  
  ```diff
  export default defineConfig({
    input: './petStore.yaml',
    output: { path: './src/gen' },
  - security: { net: { public: false } },
  })
  ```
- Name Kubb Studio and the extension registry in the `why:` line of `KUBB_INPUT_REQUEST_FAILED`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - A refused `kubb studio push` or `kubb studio build` blamed a URL set as `input` before.
  - The line now also covers a request that times out.
- Name the plugin or adapter when its factory is in the config without a call. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  ```diff
  - plugins[0] is a function ("pluginName"), not a plugin.
  + plugins[0] is the factory of "plugin-zod", not a plugin.
  ```
- Type `ctx.adapter` in a plugin's `finalize` as `Adapter | null`, since a config can have no adapter. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - Templates and printers keep a `ctx.adapter` that is always set.
  - A `finalize` that reads it needs a check, such as `ctx.adapter?.name`.

### @kubb/kit

#### Bug Fixes

- Correct the JSDoc that editors show for `@kubb/kit`, `@kubb/core` and `defineConfig`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - `ctx.from(...).resolver.name()` shows the real shape of `import`: `{ names: [{ name }], path }`.
  - `code` no longer asks for a `root` on the imports of a file that a template returns.
  - `group.name` says that `type: 'path'` passes the full URL path.
- Run on every Node.js version from 24 on. Kubb stopped on Node.js 25, and on 24.0 to 24.10. ([#5188](https://github.com/kubb-labs/kubb/pull/5188), [`7bfe5c4`](https://github.com/kubb-labs/kubb/commit/7bfe5c49c250fa1608313403fa8dc19a5c369eab))
  
  ```diff [package.json]
  - "engines": { "node": "^24.11.0 || >=26.0.0" }
  + "engines": { "node": ">=24" }
  ```
- Stop with `KUBB_INVALID_CONFIG` for a config that still sets `security`, `parsers`, or `storage`, which Kubb 6 removed. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - Kubb ignored them before. Without `security`, it read files and hosts that Kubb 5 refused.
  
  ```diff
  export default defineConfig({
    input: './petStore.yaml',
    output: { path: './src/gen' },
  - security: { net: { public: false } },
  })
  ```
- Type `ctx.adapter` in a plugin's `finalize` as `Adapter | null`, since a config can have no adapter. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - Templates and printers keep a `ctx.adapter` that is always set.
  - A `finalize` that reads it needs a check, such as `ctx.adapter?.name`.
- Pass every field of the document metadata to an `output.banner` or `output.footer` function. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - `meta.license`, `meta.contact`, `meta.tags` and the other `BannerMeta` fields were always `undefined` before.
- Generate every operation for an empty `include`, also when `exclude` or `override` is set. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - `include: []` next to a non-empty `exclude` left out all operations.
- Say that the `input` is a folder when it points at one. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  ```diff
  - KUBB_ADAPTER_FAILED: adapter "oas" crashed: EISDIR: illegal operation on a directory, read
  + KUBB_INPUT_NOT_FOUND: The `input` is a folder, not a file: /app/specs
  ```
- Make `resolver.default.file()` ignore the `file.baseName` and `file.path` overrides of a resolver. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - Use `resolver.file()` for a file that follows the overrides.

### @kubb/plugin-barrel

#### Bug Fixes

- Correct the JSDoc that editors show for `@kubb/kit`, `@kubb/core` and `defineConfig`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - `ctx.from(...).resolver.name()` shows the real shape of `import`: `{ names: [{ name }], path }`.
  - `code` no longer asks for a `root` on the imports of a file that a template returns.
  - `group.name` says that `type: 'path'` passes the full URL path.
- Run on every Node.js version from 24 on. Kubb stopped on Node.js 25, and on 24.0 to 24.10. ([#5188](https://github.com/kubb-labs/kubb/pull/5188), [`7bfe5c4`](https://github.com/kubb-labs/kubb/commit/7bfe5c49c250fa1608313403fa8dc19a5c369eab))
  
  ```diff [package.json]
  - "engines": { "node": "^24.11.0 || >=26.0.0" }
  + "engines": { "node": ">=24" }
  ```
- Accept two files that each declare a private helper with the same name in a `type: 'all'` barrel. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - The build failed with `KUBB_BARREL_DUPLICATE_EXPORT`, although neither file exports the helper.
- Accept a file that exports a type and a value with the same name. It failed with `KUBB_BARREL_DUPLICATE_EXPORT` before. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - The `named` barrel re-exports the name once, which carries both.
  
  ```ts
  export { Pet } from './pet.ts'
  ```

### @kubb/renderer-jsx

#### Bug Fixes

- Run on every Node.js version from 24 on. Kubb stopped on Node.js 25, and on 24.0 to 24.10. ([#5188](https://github.com/kubb-labs/kubb/pull/5188), [`7bfe5c4`](https://github.com/kubb-labs/kubb/commit/7bfe5c49c250fa1608313403fa8dc19a5c369eab))
  
  ```diff [package.json]
  - "engines": { "node": "^24.11.0 || >=26.0.0" }
  + "engines": { "node": ">=24" }
  ```
- Return complete `FileNode`s from `renderJsx`, with `kind`, `id`, `name` and `extname` set. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - `file.name` was `undefined` before, although its type is `string`.
  - A template can return `renderJsx(element)[0]`. Kubb refused that file before.

### @kubb/schema-json

#### Bug Fixes

- Run on every Node.js version from 24 on. Kubb stopped on Node.js 25, and on 24.0 to 24.10. ([#5188](https://github.com/kubb-labs/kubb/pull/5188), [`7bfe5c4`](https://github.com/kubb-labs/kubb/commit/7bfe5c49c250fa1608313403fa8dc19a5c369eab))
  
  ```diff [package.json]
  - "engines": { "node": "^24.11.0 || >=26.0.0" }
  + "engines": { "node": ">=24" }
  ```

### @kubb/studio

#### Bug Fixes

- Run on every Node.js version from 24 on. Kubb stopped on Node.js 25, and on 24.0 to 24.10. ([#5188](https://github.com/kubb-labs/kubb/pull/5188), [`7bfe5c4`](https://github.com/kubb-labs/kubb/commit/7bfe5c49c250fa1608313403fa8dc19a5c369eab))
  
  ```diff [package.json]
  - "engines": { "node": "^24.11.0 || >=26.0.0" }
  + "engines": { "node": ">=24" }
  ```
- Exit with `130` on Ctrl+C while a spinner shows. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - A script no longer reads a canceled run as a finished one. Kubb exited with `0` before.
- Send no string value of a plugin option in telemetry. Each one is now `"string"`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - One-word values, such as `output.path: 'types'`, were sent as written, so a name you chose could leave your machine.
- Print `Expires never` for a build that Kubb Studio keeps, such as a release. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  ```diff
  -  Expires 9999-12-31
  +  Expires never
  ```
- Remove the flags of `kubb studio pair` that never had an effect: `--allow-*`, `--config` and `--attach`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - `pair` takes `--url`, `--no-open` and `--log-level`, and refuses any other flag.
  - Pass `--allow-*` to `kubb studio start` or `kubb studio run`, which grant the permissions.
- Point to where Kubb Studio creates a CI or API token when `KUBB_TOKEN` is missing: Settings › Organization › Integrations. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))

### kubb

#### Bug Fixes

- Correct the JSDoc that editors show for `@kubb/kit`, `@kubb/core` and `defineConfig`. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - `ctx.from(...).resolver.name()` shows the real shape of `import`: `{ names: [{ name }], path }`.
  - `code` no longer asks for a `root` on the imports of a file that a template returns.
  - `group.name` says that `type: 'path'` passes the full URL path.
- Run on every Node.js version from 24 on. Kubb stopped on Node.js 25, and on 24.0 to 24.10. ([#5188](https://github.com/kubb-labs/kubb/pull/5188), [`7bfe5c4`](https://github.com/kubb-labs/kubb/commit/7bfe5c49c250fa1608313403fa8dc19a5c369eab))
  
  ```diff [package.json]
  - "engines": { "node": "^24.11.0 || >=26.0.0" }
  + "engines": { "node": ">=24" }
  ```
- Report `KUBB_INVALID_CONFIG` for a `defineConfig()` that gets no config object. ([#5187](https://github.com/kubb-labs/kubb/pull/5187), [`437ecb8`](https://github.com/kubb-labs/kubb/commit/437ecb86285ee3e3c7e0ee8407d2a6280475ee31))
  
  - `defineConfig(() => undefined)` and `defineConfig([null])` failed with `KUBB_CONFIG_FAILED` and a `TypeError`.

### unplugin-kubb

#### Bug Fixes

- Run on every Node.js version from 24 on. Kubb stopped on Node.js 25, and on 24.0 to 24.10. ([#5188](https://github.com/kubb-labs/kubb/pull/5188), [`7bfe5c4`](https://github.com/kubb-labs/kubb/commit/7bfe5c49c250fa1608313403fa8dc19a5c369eab))
  
  ```diff [package.json]
  - "engines": { "node": "^24.11.0 || >=26.0.0" }
  + "engines": { "node": ">=24" }
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v6.0.0-beta.1 — Dec 30, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Generate the parameter, body, response, header, or path item behind a `$ref` that points at another `$ref`. ([#5143](https://github.com/kubb-labs/kubb/pull/5143), [`ea2369c`](https://github.com/kubb-labs/kubb/commit/ea2369c4d81a1bed0a7c4737aaec69f93e55bc5d))

### @kubb/ast

#### Breaking Changes

- Remove the exports of `@kubb/core` that only Kubb itself used, and the subpaths of `@kubb/ast`.
  
  - Remove `printSummary`, `logLevel`, `formatFileRow`, `kubbStorage`, `resolveKubbDir`, `findDeclarations`, and `createFileInliner`.
  - Add `Diagnostics.register()` for the codes of your own package.
  - To upgrade, read `files`, `diagnostics`, and `success` from the result of `generate()`, and replace `@kubb/ast/http` with `ast.http`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#run-a-build-from-code). ([#5143](https://github.com/kubb-labs/kubb/pull/5143), [`ea2369c`](https://github.com/kubb-labs/kubb/commit/ea2369c4d81a1bed0a7c4737aaec69f93e55bc5d))

### @kubb/build

#### Breaking Changes

- Follow a build with events, which are plain JSON, and stop it with `cancel()`. They replace most hooks. ([#5136](https://github.com/kubb-labs/kubb/pull/5136), [`83682f2`](https://github.com/kubb-labs/kubb/commit/83682f27a9789a8b493986d49f1b7e953cbbb549))
  
  - Add `events` and `cancel()` to `Kubb.generate(configs)`, and `createRun()` for a run of your own.
  - Remove every `kubb:*` hook except `kubb:file:processed`, `kubb:plugins:start`, and `kubb:plugins:done`.
  - To upgrade, read the event that replaces your hook. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#hooks).
  
  ```diff [generate.ts]
  - kubb.hooks.hook('kubb:build:start', onStart)
  - kubb.hooks.hook('kubb:plugins:end', onDone)
  + kubb.hooks.hook('kubb:plugins:start', onStart)
  + kubb.hooks.hook('kubb:plugins:done', onDone)
  ```

### @kubb/cli

#### Breaking Changes

- Remove `kubb-lock.json`. `kubb generate` generates, formats, and lints on every run. ([#5162](https://github.com/kubb-labs/kubb/pull/5162), [`4df086a`](https://github.com/kubb-labs/kubb/commit/4df086ab7a3d49654d25951e261814a5e7becedf))
  
  - Remove the `--check`, `--force`, and `--no-lockfile` flags, `Kubb.isUpToDate()`, and `createLockfile()`.
  - Build in memory with `--dry-run`, and leave the line counts out of the run summary.
  - To upgrade, delete `kubb-lock.json` and replace `--check` in CI. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#lockfile).
  
  ```diff [.github/workflows/kubb-check.yml]
  - - run: npx kubb generate --check
  + - run: npx kubb generate
  + - run: git add src/gen && git diff --cached --exit-code --stat
  ```
- Remove the `security` option. Kubb reads the files and URLs a `$ref` names, also on a Kubb Studio runner. ([#5137](https://github.com/kubb-labs/kubb/pull/5137), [`69e074a`](https://github.com/kubb-labs/kubb/commit/69e074a91a16710e4b8a05d40341c23477a84964))
  
  - Refuse a `$ref` in a git `input` that points at a local file outside its repository.
  - Install extensions from `kubb.dev` only, and ignore `KUBB_REGISTRY`.
  - To upgrade, remove `security` from the config. v6 ignores it, so a file or host it refused is then read. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#security).
  
  ```diff [kubb.config.ts]
  - security: { read: { allow: ['../shared-schemas'] } },
  ```

#### Bug Fixes

- Hide the password and query string of a spec URL in errors, the terminal, and the `'full'` banner. ([#5169](https://github.com/kubb-labs/kubb/pull/5169), [`d23df9c`](https://github.com/kubb-labs/kubb/commit/d23df9c237474a10913fd797fa622d82b82e0ee9))
  
  ```diff
  - * Source: openapi.yaml?token=abc
  + * Source: openapi.yaml
  ```
- Say why `kubb init` stops when no version of a plugin supports your Kubb or Node.js version. ([#5163](https://github.com/kubb-labs/kubb/pull/5163), [`20f36a7`](https://github.com/kubb-labs/kubb/commit/20f36a7e5ee69df2600b2115d1550d3f79b3561c))

### @kubb/core

#### Breaking Changes

- Remove the exports of `@kubb/core` that only Kubb itself used, and the subpaths of `@kubb/ast`.
  
  - Remove `printSummary`, `logLevel`, `formatFileRow`, `kubbStorage`, `resolveKubbDir`, `findDeclarations`, and `createFileInliner`.
  - Add `Diagnostics.register()` for the codes of your own package.
  - To upgrade, read `files`, `diagnostics`, and `success` from the result of `generate()`, and replace `@kubb/ast/http` with `ast.http`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#run-a-build-from-code). ([#5143](https://github.com/kubb-labs/kubb/pull/5143), [`ea2369c`](https://github.com/kubb-labs/kubb/commit/ea2369c4d81a1bed0a7c4737aaec69f93e55bc5d))
- Run a build from code with `generate()` only. It throws when the run fails. ([#5135](https://github.com/kubb-labs/kubb/pull/5135), [`06b408d`](https://github.com/kubb-labs/kubb/commit/06b408d6d9246b8d9939e7de3493d01f45914e12))
  
  - Remove `build()`, `safeBuild()`, `setup()`, `driver`, and `dispose()` from the `Kubb` instance.
  - To upgrade, replace `build()` with `generate()`, and `safeBuild()` with `generate({ throwOnError: false })`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#run-a-build-from-code).
  
  ```diff [generate.ts]
  - const { files } = await createKubb(config).build()
  + const { files } = await createKubb(config).generate()
  ```
- Follow a build with events, which are plain JSON, and stop it with `cancel()`. They replace most hooks. ([#5136](https://github.com/kubb-labs/kubb/pull/5136), [`83682f2`](https://github.com/kubb-labs/kubb/commit/83682f27a9789a8b493986d49f1b7e953cbbb549))
  
  - Add `events` and `cancel()` to `Kubb.generate(configs)`, and `createRun()` for a run of your own.
  - Remove every `kubb:*` hook except `kubb:file:processed`, `kubb:plugins:start`, and `kubb:plugins:done`.
  - To upgrade, read the event that replaces your hook. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#hooks).
  
  ```diff [generate.ts]
  - kubb.hooks.hook('kubb:build:start', onStart)
  - kubb.hooks.hook('kubb:plugins:end', onDone)
  + kubb.hooks.hook('kubb:plugins:start', onStart)
  + kubb.hooks.hook('kubb:plugins:done', onDone)
  ```
- Replace the `storage` option with `output.write`. Kubb writes the generated files to disk itself. ([#5134](https://github.com/kubb-labs/kubb/pull/5134), [`2295ab1`](https://github.com/kubb-labs/kubb/commit/2295ab14f53c9bfb3cce08a0b6180e8a206c5e34))
  
  - Set `output.write: false` to write nothing. Each file in the result then holds its source as `text`.
  - To upgrade, remove `storage: fsStorage()`, and replace `memoryStorage()` with `output.write: false`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#storage).
  
  ```diff [plugin.test.ts]
  - const { files, storage } = await createKubb({ ...config, storage: memoryStorage() }).build()
  - const source = await storage.readItem(files[0]!.path)
  + const { files } = await createKubb({ ...config, output: { path: './gen', write: false } }).generate()
  + const source = files[0]?.text
  ```
- Remove `kubb-lock.json`. `kubb generate` generates, formats, and lints on every run. ([#5162](https://github.com/kubb-labs/kubb/pull/5162), [`4df086a`](https://github.com/kubb-labs/kubb/commit/4df086ab7a3d49654d25951e261814a5e7becedf))
  
  - Remove the `--check`, `--force`, and `--no-lockfile` flags, `Kubb.isUpToDate()`, and `createLockfile()`.
  - Build in memory with `--dry-run`, and leave the line counts out of the run summary.
  - To upgrade, delete `kubb-lock.json` and replace `--check` in CI. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#lockfile).
  
  ```diff [.github/workflows/kubb-check.yml]
  - - run: npx kubb generate --check
  + - run: npx kubb generate
  + - run: git add src/gen && git diff --cached --exit-code --stat
  ```
- Remove the `security` option. Kubb reads the files and URLs a `$ref` names, also on a Kubb Studio runner. ([#5137](https://github.com/kubb-labs/kubb/pull/5137), [`69e074a`](https://github.com/kubb-labs/kubb/commit/69e074a91a16710e4b8a05d40341c23477a84964))
  
  - Refuse a `$ref` in a git `input` that points at a local file outside its repository.
  - Install extensions from `kubb.dev` only, and ignore `KUBB_REGISTRY`.
  - To upgrade, remove `security` from the config. v6 ignores it, so a file or host it refused is then read. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#security).
  
  ```diff [kubb.config.ts]
  - security: { read: { allow: ['../shared-schemas'] } },
  ```
- Return everything a plugin does from `setup`, with a new `finalize` part. ([#5136](https://github.com/kubb-labs/kubb/pull/5136), [`83682f2`](https://github.com/kubb-labs/kubb/commit/83682f27a9789a8b493986d49f1b7e953cbbb549))
  
  - Add `finalize(files, ctx)`, which runs once after every plugin's templates and returns files to add, such as an index.
  - Remove `hooks`, `enforce`, `ctx.setOptions`, `ctx.injectFile`, and `isAggregation` in a `banner` or `footer` function.
  - To upgrade, move a `kubb:plugins:end` listener to `finalize`, and replace `enforce` with `dependencies`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#plugin-authors).
  
  ```diff [plugin-example.ts]
  - setup(options, ctx) { ctx.setOptions(options); ctx.injectFile(file) }
  + setup: (options) => ({ options, files: [file] })
  ```

#### Features

- Treat a spec of another format, such as AsyncAPI, the same as OpenAPI. ([#5161](https://github.com/kubb-labs/kubb/pull/5161), [`be3542b`](https://github.com/kubb-labs/kubb/commit/be3542bb904bce46416e1957089ee5b1ec7e750a))
  
  - Read a one-line YAML `input` with any key, such as `asyncapi: 3.0.0`, as a spec.
  - Match `include`, `exclude`, and `override` on any node that has the field, such as `tag` on a node with `tags`.
  - Print `Version` in the `'full'` banner, which changes that line in every generated file.
  
  ```diff
  - * OpenAPI spec version: 1.0.0
  + * Version: 1.0.0
  ```

#### Bug Fixes

- Hide the password and query string of a spec URL in errors, the terminal, and the `'full'` banner. ([#5169](https://github.com/kubb-labs/kubb/pull/5169), [`d23df9c`](https://github.com/kubb-labs/kubb/commit/d23df9c237474a10913fd797fa622d82b82e0ee9))
  
  ```diff
  - * Source: openapi.yaml?token=abc
  + * Source: openapi.yaml
  ```

### @kubb/kit

#### Breaking Changes

- Follow a build with events, which are plain JSON, and stop it with `cancel()`. They replace most hooks. ([#5136](https://github.com/kubb-labs/kubb/pull/5136), [`83682f2`](https://github.com/kubb-labs/kubb/commit/83682f27a9789a8b493986d49f1b7e953cbbb549))
  
  - Add `events` and `cancel()` to `Kubb.generate(configs)`, and `createRun()` for a run of your own.
  - Remove every `kubb:*` hook except `kubb:file:processed`, `kubb:plugins:start`, and `kubb:plugins:done`.
  - To upgrade, read the event that replaces your hook. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#hooks).
  
  ```diff [generate.ts]
  - kubb.hooks.hook('kubb:build:start', onStart)
  - kubb.hooks.hook('kubb:plugins:end', onDone)
  + kubb.hooks.hook('kubb:plugins:start', onStart)
  + kubb.hooks.hook('kubb:plugins:done', onDone)
  ```
- Replace the `storage` option with `output.write`. Kubb writes the generated files to disk itself. ([#5134](https://github.com/kubb-labs/kubb/pull/5134), [`2295ab1`](https://github.com/kubb-labs/kubb/commit/2295ab14f53c9bfb3cce08a0b6180e8a206c5e34))
  
  - Set `output.write: false` to write nothing. Each file in the result then holds its source as `text`.
  - To upgrade, remove `storage: fsStorage()`, and replace `memoryStorage()` with `output.write: false`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#storage).
  
  ```diff [plugin.test.ts]
  - const { files, storage } = await createKubb({ ...config, storage: memoryStorage() }).build()
  - const source = await storage.readItem(files[0]!.path)
  + const { files } = await createKubb({ ...config, output: { path: './gen', write: false } }).generate()
  + const source = files[0]?.text
  ```
- Remove the `security` option. Kubb reads the files and URLs a `$ref` names, also on a Kubb Studio runner. ([#5137](https://github.com/kubb-labs/kubb/pull/5137), [`69e074a`](https://github.com/kubb-labs/kubb/commit/69e074a91a16710e4b8a05d40341c23477a84964))
  
  - Refuse a `$ref` in a git `input` that points at a local file outside its repository.
  - Install extensions from `kubb.dev` only, and ignore `KUBB_REGISTRY`.
  - To upgrade, remove `security` from the config. v6 ignores it, so a file or host it refused is then read. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#security).
  
  ```diff [kubb.config.ts]
  - security: { read: { allow: ['../shared-schemas'] } },
  ```
- Return everything a plugin does from `setup`, with a new `finalize` part. ([#5136](https://github.com/kubb-labs/kubb/pull/5136), [`83682f2`](https://github.com/kubb-labs/kubb/commit/83682f27a9789a8b493986d49f1b7e953cbbb549))
  
  - Add `finalize(files, ctx)`, which runs once after every plugin's templates and returns files to add, such as an index.
  - Remove `hooks`, `enforce`, `ctx.setOptions`, `ctx.injectFile`, and `isAggregation` in a `banner` or `footer` function.
  - To upgrade, move a `kubb:plugins:end` listener to `finalize`, and replace `enforce` with `dependencies`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#plugin-authors).
  
  ```diff [plugin-example.ts]
  - setup(options, ctx) { ctx.setOptions(options); ctx.injectFile(file) }
  + setup: (options) => ({ options, files: [file] })
  ```

#### Features

- Treat a spec of another format, such as AsyncAPI, the same as OpenAPI. ([#5161](https://github.com/kubb-labs/kubb/pull/5161), [`be3542b`](https://github.com/kubb-labs/kubb/commit/be3542bb904bce46416e1957089ee5b1ec7e750a))
  
  - Read a one-line YAML `input` with any key, such as `asyncapi: 3.0.0`, as a spec.
  - Match `include`, `exclude`, and `override` on any node that has the field, such as `tag` on a node with `tags`.
  - Print `Version` in the `'full'` banner, which changes that line in every generated file.
  
  ```diff
  - * OpenAPI spec version: 1.0.0
  + * Version: 1.0.0
  ```

#### Bug Fixes

- Hide the password and query string of a spec URL in errors, the terminal, and the `'full'` banner. ([#5169](https://github.com/kubb-labs/kubb/pull/5169), [`d23df9c`](https://github.com/kubb-labs/kubb/commit/d23df9c237474a10913fd797fa622d82b82e0ee9))
  
  ```diff
  - * Source: openapi.yaml?token=abc
  + * Source: openapi.yaml
  ```

### @kubb/schema-json

#### Bug Fixes

- Generate the parameter, body, response, header, or path item behind a `$ref` that points at another `$ref`. ([#5143](https://github.com/kubb-labs/kubb/pull/5143), [`ea2369c`](https://github.com/kubb-labs/kubb/commit/ea2369c4d81a1bed0a7c4737aaec69f93e55bc5d))

### @kubb/studio

#### Breaking Changes

- Return `{ events, closed }` from `connectRunner()` and `serveRunner()`, with the build and the connection in one stream. ([#5143](https://github.com/kubb-labs/kubb/pull/5143), [`ea2369c`](https://github.com/kubb-labs/kubb/commit/ea2369c4d81a1bed0a7c4737aaec69f93e55bc5d))
  
  - Rename `studio:command` to `studio:request:done`, and merge `studio:warn` and `studio:error` into `studio:message`.
  - Merge `studio:reconnecting` into `studio:disconnected`, and remove the `debug` option.
  - To upgrade, read `events` where you had a `studio:*` listener, and await `closed`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#hooks).
  
  ```diff [runner.ts]
  - await connectRunner({ ...options, hooks })
  + const { events, closed } = connectRunner(options)
  ```

#### Bug Fixes

- Hide the password and query string of a spec URL in errors, the terminal, and the `'full'` banner. ([#5169](https://github.com/kubb-labs/kubb/pull/5169), [`d23df9c`](https://github.com/kubb-labs/kubb/commit/d23df9c237474a10913fd797fa622d82b82e0ee9))
  
  ```diff
  - * Source: openapi.yaml?token=abc
  + * Source: openapi.yaml
  ```

### kubb

#### Breaking Changes

- Run a build from code with `generate()` only. It throws when the run fails. ([#5135](https://github.com/kubb-labs/kubb/pull/5135), [`06b408d`](https://github.com/kubb-labs/kubb/commit/06b408d6d9246b8d9939e7de3493d01f45914e12))
  
  - Remove `build()`, `safeBuild()`, `setup()`, `driver`, and `dispose()` from the `Kubb` instance.
  - To upgrade, replace `build()` with `generate()`, and `safeBuild()` with `generate({ throwOnError: false })`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#run-a-build-from-code).
  
  ```diff [generate.ts]
  - const { files } = await createKubb(config).build()
  + const { files } = await createKubb(config).generate()
  ```
- Follow a build with events, which are plain JSON, and stop it with `cancel()`. They replace most hooks. ([#5136](https://github.com/kubb-labs/kubb/pull/5136), [`83682f2`](https://github.com/kubb-labs/kubb/commit/83682f27a9789a8b493986d49f1b7e953cbbb549))
  
  - Add `events` and `cancel()` to `Kubb.generate(configs)`, and `createRun()` for a run of your own.
  - Remove every `kubb:*` hook except `kubb:file:processed`, `kubb:plugins:start`, and `kubb:plugins:done`.
  - To upgrade, read the event that replaces your hook. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#hooks).
  
  ```diff [generate.ts]
  - kubb.hooks.hook('kubb:build:start', onStart)
  - kubb.hooks.hook('kubb:plugins:end', onDone)
  + kubb.hooks.hook('kubb:plugins:start', onStart)
  + kubb.hooks.hook('kubb:plugins:done', onDone)
  ```
- Remove `kubb-lock.json`. `kubb generate` generates, formats, and lints on every run. ([#5162](https://github.com/kubb-labs/kubb/pull/5162), [`4df086a`](https://github.com/kubb-labs/kubb/commit/4df086ab7a3d49654d25951e261814a5e7becedf))
  
  - Remove the `--check`, `--force`, and `--no-lockfile` flags, `Kubb.isUpToDate()`, and `createLockfile()`.
  - Build in memory with `--dry-run`, and leave the line counts out of the run summary.
  - To upgrade, delete `kubb-lock.json` and replace `--check` in CI. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#lockfile).
  
  ```diff [.github/workflows/kubb-check.yml]
  - - run: npx kubb generate --check
  + - run: npx kubb generate
  + - run: git add src/gen && git diff --cached --exit-code --stat
  ```
- Return everything a plugin does from `setup`, with a new `finalize` part. ([#5136](https://github.com/kubb-labs/kubb/pull/5136), [`83682f2`](https://github.com/kubb-labs/kubb/commit/83682f27a9789a8b493986d49f1b7e953cbbb549))
  
  - Add `finalize(files, ctx)`, which runs once after every plugin's templates and returns files to add, such as an index.
  - Remove `hooks`, `enforce`, `ctx.setOptions`, `ctx.injectFile`, and `isAggregation` in a `banner` or `footer` function.
  - To upgrade, move a `kubb:plugins:end` listener to `finalize`, and replace `enforce` with `dependencies`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#plugin-authors).
  
  ```diff [plugin-example.ts]
  - setup(options, ctx) { ctx.setOptions(options); ctx.injectFile(file) }
  + setup: (options) => ({ options, files: [file] })
  ```

### unplugin-kubb

#### Breaking Changes

- Follow a build with events, which are plain JSON, and stop it with `cancel()`. They replace most hooks. ([#5136](https://github.com/kubb-labs/kubb/pull/5136), [`83682f2`](https://github.com/kubb-labs/kubb/commit/83682f27a9789a8b493986d49f1b7e953cbbb549))
  
  - Add `events` and `cancel()` to `Kubb.generate(configs)`, and `createRun()` for a run of your own.
  - Remove every `kubb:*` hook except `kubb:file:processed`, `kubb:plugins:start`, and `kubb:plugins:done`.
  - To upgrade, read the event that replaces your hook. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#hooks).
  
  ```diff [generate.ts]
  - kubb.hooks.hook('kubb:build:start', onStart)
  - kubb.hooks.hook('kubb:plugins:end', onDone)
  + kubb.hooks.hook('kubb:plugins:start', onStart)
  + kubb.hooks.hook('kubb:plugins:done', onDone)
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v6.0.0-beta.0 — Dec 29, 2026

### @kubb/adapter-oas

#### Breaking Changes

- Require Node.js 24.11 or later and ship every package as ESM only. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - Node.js 22, 23, and 25 no longer work.
  - The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
  - To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.
  
  ```diff [package.json]
  - "engines": { "node": ">=22.22" }
  + "engines": { "node": "^24.11.0 || >=26.0.0" }
  ```
- Remove every API that Kubb v5 deprecated. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - A plugin's `setup` returns its parts, and hooks and templates read the build from `ctx`.
  - `ImportNode`, `ExportNode`, and `SourceNode` keep only `names`, `space`, and `export`.
  - To upgrade, replace each API in the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5) while you are still on v5.
  
  ```diff [plugin-example.ts]
  - setup() { this.addTemplate(template) }
  + setup: (options) => ({ options, templates: [template] })
  ```

### @kubb/ast

#### Breaking Changes

- Require Node.js 24.11 or later and ship every package as ESM only. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - Node.js 22, 23, and 25 no longer work.
  - The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
  - To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.
  
  ```diff [package.json]
  - "engines": { "node": ">=22.22" }
  + "engines": { "node": "^24.11.0 || >=26.0.0" }
  ```
- Remove every API that Kubb v5 deprecated. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - A plugin's `setup` returns its parts, and hooks and templates read the build from `ctx`.
  - `ImportNode`, `ExportNode`, and `SourceNode` keep only `names`, `space`, and `export`.
  - To upgrade, replace each API in the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5) while you are still on v5.
  
  ```diff [plugin-example.ts]
  - setup() { this.addTemplate(template) }
  + setup: (options) => ({ options, templates: [template] })
  ```

### @kubb/build

#### Breaking Changes

- Require Node.js 24.11 or later and ship every package as ESM only. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - Node.js 22, 23, and 25 no longer work.
  - The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
  - To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.
  
  ```diff [package.json]
  - "engines": { "node": ">=22.22" }
  + "engines": { "node": "^24.11.0 || >=26.0.0" }
  ```

### @kubb/cli

#### Breaking Changes

- Require Node.js 24.11 or later and ship every package as ESM only. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - Node.js 22, 23, and 25 no longer work.
  - The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
  - To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.
  
  ```diff [package.json]
  - "engines": { "node": ">=22.22" }
  + "engines": { "node": "^24.11.0 || >=26.0.0" }
  ```

### @kubb/core

#### Breaking Changes

- Require Node.js 24.11 or later and ship every package as ESM only. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - Node.js 22, 23, and 25 no longer work.
  - The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
  - To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.
  
  ```diff [package.json]
  - "engines": { "node": ">=22.22" }
  + "engines": { "node": "^24.11.0 || >=26.0.0" }
  ```
- Remove every API that Kubb v5 deprecated. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - A plugin's `setup` returns its parts, and hooks and templates read the build from `ctx`.
  - `ImportNode`, `ExportNode`, and `SourceNode` keep only `names`, `space`, and `export`.
  - To upgrade, replace each API in the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5) while you are still on v5.
  
  ```diff [plugin-example.ts]
  - setup() { this.addTemplate(template) }
  + setup: (options) => ({ options, templates: [template] })
  ```

### @kubb/kit

#### Breaking Changes

- Require Node.js 24.11 or later and ship every package as ESM only. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - Node.js 22, 23, and 25 no longer work.
  - The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
  - To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.
  
  ```diff [package.json]
  - "engines": { "node": ">=22.22" }
  + "engines": { "node": "^24.11.0 || >=26.0.0" }
  ```
- Remove every API that Kubb v5 deprecated. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - A plugin's `setup` returns its parts, and hooks and templates read the build from `ctx`.
  - `ImportNode`, `ExportNode`, and `SourceNode` keep only `names`, `space`, and `export`.
  - To upgrade, replace each API in the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5) while you are still on v5.
  
  ```diff [plugin-example.ts]
  - setup() { this.addTemplate(template) }
  + setup: (options) => ({ options, templates: [template] })
  ```

### @kubb/plugin-barrel

#### Breaking Changes

- Require Node.js 24.11 or later and ship every package as ESM only. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - Node.js 22, 23, and 25 no longer work.
  - The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
  - To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.
  
  ```diff [package.json]
  - "engines": { "node": ">=22.22" }
  + "engines": { "node": "^24.11.0 || >=26.0.0" }
  ```

### @kubb/renderer-jsx

#### Breaking Changes

- Require Node.js 24.11 or later and ship every package as ESM only. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - Node.js 22, 23, and 25 no longer work.
  - The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
  - To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.
  
  ```diff [package.json]
  - "engines": { "node": ">=22.22" }
  + "engines": { "node": "^24.11.0 || >=26.0.0" }
  ```
- Remove every API that Kubb v5 deprecated. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - A plugin's `setup` returns its parts, and hooks and templates read the build from `ctx`.
  - `ImportNode`, `ExportNode`, and `SourceNode` keep only `names`, `space`, and `export`.
  - To upgrade, replace each API in the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5) while you are still on v5.
  
  ```diff [plugin-example.ts]
  - setup() { this.addTemplate(template) }
  + setup: (options) => ({ options, templates: [template] })
  ```

### @kubb/sandbox

#### Breaking Changes

- Require Node.js 24.11 or later and ship every package as ESM only. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - Node.js 22, 23, and 25 no longer work.
  - The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
  - To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.
  
  ```diff [package.json]
  - "engines": { "node": ">=22.22" }
  + "engines": { "node": "^24.11.0 || >=26.0.0" }
  ```

### @kubb/schema-json

#### Breaking Changes

- Require Node.js 24.11 or later and ship every package as ESM only. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - Node.js 22, 23, and 25 no longer work.
  - The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
  - To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.
  
  ```diff [package.json]
  - "engines": { "node": ">=22.22" }
  + "engines": { "node": "^24.11.0 || >=26.0.0" }
  ```

### @kubb/studio

#### Breaking Changes

- Require Node.js 24.11 or later and ship every package as ESM only. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - Node.js 22, 23, and 25 no longer work.
  - The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
  - To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.
  
  ```diff [package.json]
  - "engines": { "node": ">=22.22" }
  + "engines": { "node": "^24.11.0 || >=26.0.0" }
  ```

### kubb

#### Breaking Changes

- Require Node.js 24.11 or later and ship every package as ESM only. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - Node.js 22, 23, and 25 no longer work.
  - The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
  - To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.
  
  ```diff [package.json]
  - "engines": { "node": ">=22.22" }
  + "engines": { "node": "^24.11.0 || >=26.0.0" }
  ```
- Remove every API that Kubb v5 deprecated. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - A plugin's `setup` returns its parts, and hooks and templates read the build from `ctx`.
  - `ImportNode`, `ExportNode`, and `SourceNode` keep only `names`, `space`, and `export`.
  - To upgrade, replace each API in the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5) while you are still on v5.
  
  ```diff [plugin-example.ts]
  - setup() { this.addTemplate(template) }
  + setup: (options) => ({ options, templates: [template] })
  ```

### unplugin-kubb

#### Breaking Changes

- Require Node.js 24.11 or later and ship every package as ESM only. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - Node.js 22, 23, and 25 no longer work.
  - The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
  - To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.
  
  ```diff [package.json]
  - "engines": { "node": ">=22.22" }
  + "engines": { "node": "^24.11.0 || >=26.0.0" }
  ```
- Remove every API that Kubb v5 deprecated. ([#5120](https://github.com/kubb-labs/kubb/pull/5120), [`4feb065`](https://github.com/kubb-labs/kubb/commit/4feb065f77ebd36696cf8d571610b161f84f66df))
  
  - A plugin's `setup` returns its parts, and hooks and templates read the build from `ctx`.
  - `ImportNode`, `ExportNode`, and `SourceNode` keep only `names`, `space`, and `export`.
  - To upgrade, replace each API in the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5) while you are still on v5.
  
  ```diff [plugin-example.ts]
  - setup() { this.addTemplate(template) }
  + setup: (options) => ({ options, templates: [template] })
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.45.2 — Dec 29, 2026

### @kubb/ast

#### Bug Fixes

- Print TypeScript and TSX in `@kubb/core`, so a config no longer needs `parsers`. ([#5125](https://github.com/kubb-labs/kubb/pull/5125), [`ae2081d`](https://github.com/kubb-labs/kubb/commit/ae2081d47692913aa1f47ff20f396de0cf30a728))
  
  - Deprecate `parsers` and `@kubb/parser-ts`. A config that sets them still builds, with a `KUBB_DEPRECATED` warning.
  - Move the `extension` option of `parserTs` to `output.extension`.
  
  ```diff
  - parsers: [parserTs({ extension: { '.ts': '.js' } })],
  - output: { path: './src/gen' },
  + output: { path: './src/gen', extension: { '.ts': '.js' } },
  ```

### @kubb/cli

#### Bug Fixes

- Print TypeScript and TSX in `@kubb/core`, so a config no longer needs `parsers`. ([#5125](https://github.com/kubb-labs/kubb/pull/5125), [`ae2081d`](https://github.com/kubb-labs/kubb/commit/ae2081d47692913aa1f47ff20f396de0cf30a728))
  
  - Deprecate `parsers` and `@kubb/parser-ts`. A config that sets them still builds, with a `KUBB_DEPRECATED` warning.
  - Move the `extension` option of `parserTs` to `output.extension`.
  
  ```diff
  - parsers: [parserTs({ extension: { '.ts': '.js' } })],
  - output: { path: './src/gen' },
  + output: { path: './src/gen', extension: { '.ts': '.js' } },
  ```

### @kubb/core

#### Bug Fixes

- Print TypeScript and TSX in `@kubb/core`, so a config no longer needs `parsers`. ([#5125](https://github.com/kubb-labs/kubb/pull/5125), [`ae2081d`](https://github.com/kubb-labs/kubb/commit/ae2081d47692913aa1f47ff20f396de0cf30a728))
  
  - Deprecate `parsers` and `@kubb/parser-ts`. A config that sets them still builds, with a `KUBB_DEPRECATED` warning.
  - Move the `extension` option of `parserTs` to `output.extension`.
  
  ```diff
  - parsers: [parserTs({ extension: { '.ts': '.js' } })],
  - output: { path: './src/gen' },
  + output: { path: './src/gen', extension: { '.ts': '.js' } },
  ```

### @kubb/kit

#### Bug Fixes

- Print TypeScript and TSX in `@kubb/core`, so a config no longer needs `parsers`. ([#5125](https://github.com/kubb-labs/kubb/pull/5125), [`ae2081d`](https://github.com/kubb-labs/kubb/commit/ae2081d47692913aa1f47ff20f396de0cf30a728))
  
  - Deprecate `parsers` and `@kubb/parser-ts`. A config that sets them still builds, with a `KUBB_DEPRECATED` warning.
  - Move the `extension` option of `parserTs` to `output.extension`.
  
  ```diff
  - parsers: [parserTs({ extension: { '.ts': '.js' } })],
  - output: { path: './src/gen' },
  + output: { path: './src/gen', extension: { '.ts': '.js' } },
  ```

### @kubb/studio

#### Bug Fixes

- Print TypeScript and TSX in `@kubb/core`, so a config no longer needs `parsers`. ([#5125](https://github.com/kubb-labs/kubb/pull/5125), [`ae2081d`](https://github.com/kubb-labs/kubb/commit/ae2081d47692913aa1f47ff20f396de0cf30a728))
  
  - Deprecate `parsers` and `@kubb/parser-ts`. A config that sets them still builds, with a `KUBB_DEPRECATED` warning.
  - Move the `extension` option of `parserTs` to `output.extension`.
  
  ```diff
  - parsers: [parserTs({ extension: { '.ts': '.js' } })],
  - output: { path: './src/gen' },
  + output: { path: './src/gen', extension: { '.ts': '.js' } },
  ```

### kubb

#### Bug Fixes

- Print TypeScript and TSX in `@kubb/core`, so a config no longer needs `parsers`. ([#5125](https://github.com/kubb-labs/kubb/pull/5125), [`ae2081d`](https://github.com/kubb-labs/kubb/commit/ae2081d47692913aa1f47ff20f396de0cf30a728))
  
  - Deprecate `parsers` and `@kubb/parser-ts`. A config that sets them still builds, with a `KUBB_DEPRECATED` warning.
  - Move the `extension` option of `parserTs` to `output.extension`.
  
  ```diff
  - parsers: [parserTs({ extension: { '.ts': '.js' } })],
  - output: { path: './src/gen' },
  + output: { path: './src/gen', extension: { '.ts': '.js' } },
  ```

### unplugin-kubb

#### Bug Fixes

- Print TypeScript and TSX in `@kubb/core`, so a config no longer needs `parsers`. ([#5125](https://github.com/kubb-labs/kubb/pull/5125), [`ae2081d`](https://github.com/kubb-labs/kubb/commit/ae2081d47692913aa1f47ff20f396de0cf30a728))
  
  - Deprecate `parsers` and `@kubb/parser-ts`. A config that sets them still builds, with a `KUBB_DEPRECATED` warning.
  - Move the `extension` option of `parserTs` to `output.extension`.
  
  ```diff
  - parsers: [parserTs({ extension: { '.ts': '.js' } })],
  - output: { path: './src/gen' },
  + output: { path: './src/gen', extension: { '.ts': '.js' } },
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.45.1 — Dec 28, 2026

### @kubb/build

#### Bug Fixes

- Update `tsdown` to 0.23.13. ([#5112](https://github.com/kubb-labs/kubb/pull/5112), [`06a8904`](https://github.com/kubb-labs/kubb/commit/06a89047b558ddc32901ef8e7860340e7de72ac4))

### @kubb/core

#### Bug Fixes

- Templates return JSX or files. Custom renderers are deprecated and work until v6. ([#5113](https://github.com/kubb-labs/kubb/pull/5113), [`4962b76`](https://github.com/kubb-labs/kubb/commit/4962b76929f1e3a6f78741019445fe3fb01cbfd7))
  
  - Add `renderJsx(element)`, which returns the files. It replaces `jsxRenderer`.
  - Deprecate `defineRenderer`, `createRenderer`, `Renderer`, `RendererFactory`, and `renderer` in `ctx.dispatch()`.
  - Write the import of a generated file as a relative path in a template that returns a `FileNode`.
  
  ```diff
  - const renderer = jsxRenderer()
  - await renderer.render(<File {...file} />)
  - const files = renderer.files
  + const files = renderJsx(<File {...file} />)
  ```

### @kubb/kit

#### Bug Fixes

- Templates return JSX or files. Custom renderers are deprecated and work until v6. ([#5113](https://github.com/kubb-labs/kubb/pull/5113), [`4962b76`](https://github.com/kubb-labs/kubb/commit/4962b76929f1e3a6f78741019445fe3fb01cbfd7))
  
  - Add `renderJsx(element)`, which returns the files. It replaces `jsxRenderer`.
  - Deprecate `defineRenderer`, `createRenderer`, `Renderer`, `RendererFactory`, and `renderer` in `ctx.dispatch()`.
  - Write the import of a generated file as a relative path in a template that returns a `FileNode`.
  
  ```diff
  - const renderer = jsxRenderer()
  - await renderer.render(<File {...file} />)
  - const files = renderer.files
  + const files = renderJsx(<File {...file} />)
  ```
- Stop the `KUBB_DEPRECATED` warning for a plugin that uses an API Kubb v6 removes.
  
  - If it stays, a plugin still uses an older `@kubb/kit`. Update `kubb` and `@kubb/*` together, such as with `pnpm update kubb "@kubb/*"`. ([#5115](https://github.com/kubb-labs/kubb/pull/5115), [`c076d7d`](https://github.com/kubb-labs/kubb/commit/c076d7df332491b531b303a3bab4c33c92096b06))
- Import a schema that the plugin leaves out from the folder its `override` sets. ([#5112](https://github.com/kubb-labs/kubb/pull/5112), [`06a8904`](https://github.com/kubb-labs/kubb/commit/06a89047b558ddc32901ef8e7860340e7de72ac4))

### @kubb/renderer-jsx

#### Bug Fixes

- Templates return JSX or files. Custom renderers are deprecated and work until v6. ([#5113](https://github.com/kubb-labs/kubb/pull/5113), [`4962b76`](https://github.com/kubb-labs/kubb/commit/4962b76929f1e3a6f78741019445fe3fb01cbfd7))
  
  - Add `renderJsx(element)`, which returns the files. It replaces `jsxRenderer`.
  - Deprecate `defineRenderer`, `createRenderer`, `Renderer`, `RendererFactory`, and `renderer` in `ctx.dispatch()`.
  - Write the import of a generated file as a relative path in a template that returns a `FileNode`.
  
  ```diff
  - const renderer = jsxRenderer()
  - await renderer.render(<File {...file} />)
  - const files = renderer.files
  + const files = renderJsx(<File {...file} />)
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.45.0 — Dec 28, 2026

### @kubb/adapter-oas

#### Features

- Define a parser with its members directly on the definition, like a plugin. ([#5077](https://github.com/kubb-labs/kubb/pull/5077), [`59baf6c`](https://github.com/kubb-labs/kubb/commit/59baf6cab35f03e84bf1d193a866935a1b40995d))
  
  - Move what `build` returned to the definition.
  - Fail with `KUBB_INVALID_PLUGIN_OPTIONS` when a config lists an adapter or parser without calling it.
  - Deprecate `AdapterOasResolvedOptions`. Use `AdapterOas['resolvedOptions']`.
  
  ```diff
  - extNames: ['.txt'],
  + match: (file) => file.extname === '.txt',
  ```

#### Bug Fixes

- Return one object from `setup` with `kubb/kit`: `{ options }`, and for a plugin also its resolver, macros, printer and templates. ([#5091](https://github.com/kubb-labs/kubb/pull/5091), [`52bc4e0`](https://github.com/kubb-labs/kubb/commit/52bc4e0a0c3e39261d76ab6712388b6da793b063))
  
  - Warn once per plugin that still uses `addTemplate`, `setResolver` or another setup function. They work until v6.
  - Keep the user's options when `setup` returns nothing.
  - `Resolver.merge(own, options.resolver)` skips an unset resolver. An array in a plugin's `resolver` option warns until v6.
  
  ```diff
  - setResolver(resolver)
  - addTemplate(template)
  - return { prefix }
  + return { options: { prefix }, resolver, templates: [template] }
  ```
- Keep `oneOf` and `anyOf` next to `allOf`. ([#5087](https://github.com/kubb-labs/kubb/pull/5087), [`6e5e321`](https://github.com/kubb-labs/kubb/commit/6e5e3214121f27fa3e8e0825dc84655261c2c0e5))
  
  ```diff
    { allOf: [Pet], oneOf: [Cat, Dog] }
  - Pet
  + Pet & (Cat | Dog)
  ```
- Place a component with a numeric name, such as `404`, after the schemas it refers to. ([#5082](https://github.com/kubb-labs/kubb/pull/5082), [`06f8253`](https://github.com/kubb-labs/kubb/commit/06f8253831bf48dbe8f48fbb0be21855a4f97f21))
- Read the discriminator values of a member when two of its `oneOf` alternatives share a nested schema. ([#5095](https://github.com/kubb-labs/kubb/pull/5095), [`3fe3993`](https://github.com/kubb-labs/kubb/commit/3fe39931da34c8207cdba34814e8ddd958e675eb))
  
  ```diff
  - Nested & { petType: 'cat' | 'dog' }
  + Nested
  ```
- Warnings on a `prefixItems` tuple item show their line in the spec. ([#5074](https://github.com/kubb-labs/kubb/pull/5074), [`cc0f061`](https://github.com/kubb-labs/kubb/commit/cc0f0615f153f5b03bfd57898290542976d5e527))
- Reword the `KUBB_INVALID_DOCUMENT` error for an input without an `openapi` or `swagger` version. ([#5076](https://github.com/kubb-labs/kubb/pull/5076), [`0a6471a`](https://github.com/kubb-labs/kubb/commit/0a6471a43d803db0b4e740ed535ffb4c457f5d12))
- Finish the check of `adapterOas({ validate: true })` before the plugins run. ([#5104](https://github.com/kubb-labs/kubb/pull/5104), [`aed1633`](https://github.com/kubb-labs/kubb/commit/aed163344fd1aa71c24bb531487ac899c7611242))

### @kubb/ast

#### Features

- Add `ast.ref.getTarget`, which gives the schema a ref points at.
  
  - Deprecate reading `schema` from a ref node, which works until v6. ([#5097](https://github.com/kubb-labs/kubb/pull/5097), [`0fa5b5b`](https://github.com/kubb-labs/kubb/commit/0fa5b5bf5d4c4073c44a9ad16cb01df7f3b0b450))

#### Bug Fixes

- Add `defineStorage` and `definePrinter`, and `defineRenderer` in `@kubb/core`.
  
  - Deprecate `createStorage`, `createRenderer` and `createPrinter`, which work until v6. ([#5077](https://github.com/kubb-labs/kubb/pull/5077), [`59baf6c`](https://github.com/kubb-labs/kubb/commit/59baf6cab35f03e84bf1d193a866935a1b40995d))
- Deprecate `GenericOperationNode`, and `createOperation` without `method` and `path`. Both work until v6. ([#5089](https://github.com/kubb-labs/kubb/pull/5089), [`fbbe2da`](https://github.com/kubb-labs/kubb/commit/fbbe2dacd57301ec41a2391b4928945c898129ed))

### @kubb/cli

#### Bug Fixes

- `kubb validate` warns when a config does not load, since its adapter and `security` limits then do not apply. ([#5078](https://github.com/kubb-labs/kubb/pull/5078), [`2392a67`](https://github.com/kubb-labs/kubb/commit/2392a672080708faa3b2a3051781dc711547d9ff))

### @kubb/core

#### Features

- Add `assertTree` and `snapshotTree` to `kubb/kit`, to test the tree of an adapter. ([#5073](https://github.com/kubb-labs/kubb/pull/5073), [`38fac3c`](https://github.com/kubb-labs/kubb/commit/38fac3c7032e89f0b8e9a212d55932e33ff953d5))
  
  ```ts
  assertTree(node)
  expect(snapshotTree(node)).toMatchSnapshot()
  ```
- Add `defineStorage` and `definePrinter`, and `defineRenderer` in `@kubb/core`.
  
  - Deprecate `createStorage`, `createRenderer` and `createPrinter`, which work until v6. ([#5077](https://github.com/kubb-labs/kubb/pull/5077), [`59baf6c`](https://github.com/kubb-labs/kubb/commit/59baf6cab35f03e84bf1d193a866935a1b40995d))
- Deprecate `build` in an adapter or a parser. It works until v6, and each build warns once per extension.
  
  - Replace `createAdapter` and `defineParser` with `defineExtension`.
  - Read `document` and `sources` from the result of `adapter.parse()`.
  - Deprecate the type `AdapterFactoryOptions`. Use `AdapterType`. ([#5104](https://github.com/kubb-labs/kubb/pull/5104), [`aed1633`](https://github.com/kubb-labs/kubb/commit/aed163344fd1aa71c24bb531487ac899c7611242))
- Return one object from `setup` with `kubb/kit`: `{ options }`, and for a plugin also its resolver, macros, printer and templates. ([#5091](https://github.com/kubb-labs/kubb/pull/5091), [`52bc4e0`](https://github.com/kubb-labs/kubb/commit/52bc4e0a0c3e39261d76ab6712388b6da793b063))
  
  - Warn once per plugin that still uses `addTemplate`, `setResolver` or another setup function. They work until v6.
  - Keep the user's options when `setup` returns nothing.
  - `Resolver.merge(own, options.resolver)` skips an unset resolver. An array in a plugin's `resolver` option warns until v6.
  
  ```diff
  - setResolver(resolver)
  - addTemplate(template)
  - return { prefix }
  + return { options: { prefix }, resolver, templates: [template] }
  ```
- Read the source document in the `setup` of a plugin. It replaces the deprecated `adapter.document`. ([#5090](https://github.com/kubb-labs/kubb/pull/5090), [`48ae5e4`](https://github.com/kubb-labs/kubb/commit/48ae5e49e739dafab4d5d460bfa0dc57ab8045ab))
  
  ```ts
  setup(options, { document }) {}
  ```
- Define a parser with its members directly on the definition, like a plugin. ([#5077](https://github.com/kubb-labs/kubb/pull/5077), [`59baf6c`](https://github.com/kubb-labs/kubb/commit/59baf6cab35f03e84bf1d193a866935a1b40995d))
  
  - Move what `build` returned to the definition.
  - Fail with `KUBB_INVALID_PLUGIN_OPTIONS` when a config lists an adapter or parser without calling it.
  - Deprecate `AdapterOasResolvedOptions`. Use `AdapterOas['resolvedOptions']`.
  
  ```diff
  - extNames: ['.txt'],
  + match: (file) => file.extname === '.txt',
  ```

#### Bug Fixes

- Read the build only through `ctx` in plugin code. `useKubb` and the functions like it work until v6. ([#5106](https://github.com/kubb-labs/kubb/pull/5106), [`258ced4`](https://github.com/kubb-labs/kubb/commit/258ced41103a0392046637ba26b01e36c966727f))
  
  - Pass `ctx` to every hook, with `ctx.getResolver(name)`, and `ctx.from(source)` to the printer factory.
  - Pass a plugin's own resolver to `resolver` in `provides`.
  - Warn once per plugin that still uses `useKubb`, `useConfig`, `getResolver`, `file`, `from` or `renderer`.
  
  ```diff
  - const resolver = useKubb().getResolver('plugin-ts')
  + const resolver = ctx.getResolver('plugin-ts')
  ```
- Check every field of `kubb-extension.json` by the rules of its JSON Schema.
  
  - Skip a manifest with an empty `displayName`, an `icon` that is not an object, or a link without HTTPS.
  - Keep ignoring unknown keys in an option, so a new field does not break older versions. ([#5109](https://github.com/kubb-labs/kubb/pull/5109), [`a281c8e`](https://github.com/kubb-labs/kubb/commit/a281c8e9bd3fb257cfd5822aac61c4dd475e6987))
- Report only a plugin's own hook time as its `duration` in `kubb:plugin:end` and the `--verbose` timings. ([#5101](https://github.com/kubb-labs/kubb/pull/5101), [`8d2b6ca`](https://github.com/kubb-labs/kubb/commit/8d2b6ca17c88552597f4c435cda9520f9fd541f8))
- The explanation of `KUBB_INVALID_DOCUMENT` fits every adapter, not only OpenAPI. ([#5076](https://github.com/kubb-labs/kubb/pull/5076), [`0a6471a`](https://github.com/kubb-labs/kubb/commit/0a6471a43d803db0b4e740ed535ffb4c457f5d12))

### @kubb/kit

#### Features

- Write an adapter with only `match` and `parse`. Kubb reads, bundles and caches the spec.
  
  - Adapters are experimental and can change in a minor release. ([#5076](https://github.com/kubb-labs/kubb/pull/5076), [`0a6471a`](https://github.com/kubb-labs/kubb/commit/0a6471a43d803db0b4e740ed535ffb4c457f5d12))
- Add `assertTree` and `snapshotTree` to `kubb/kit`, to test the tree of an adapter. ([#5073](https://github.com/kubb-labs/kubb/pull/5073), [`38fac3c`](https://github.com/kubb-labs/kubb/commit/38fac3c7032e89f0b8e9a212d55932e33ff953d5))
  
  ```ts
  assertTree(node)
  expect(snapshotTree(node)).toMatchSnapshot()
  ```
- Add `defineStorage` and `definePrinter`, and `defineRenderer` in `@kubb/core`.
  
  - Deprecate `createStorage`, `createRenderer` and `createPrinter`, which work until v6. ([#5077](https://github.com/kubb-labs/kubb/pull/5077), [`59baf6c`](https://github.com/kubb-labs/kubb/commit/59baf6cab35f03e84bf1d193a866935a1b40995d))
- Deprecate `build` in an adapter or a parser. It works until v6, and each build warns once per extension.
  
  - Replace `createAdapter` and `defineParser` with `defineExtension`.
  - Read `document` and `sources` from the result of `adapter.parse()`.
  - Deprecate the type `AdapterFactoryOptions`. Use `AdapterType`. ([#5104](https://github.com/kubb-labs/kubb/pull/5104), [`aed1633`](https://github.com/kubb-labs/kubb/commit/aed163344fd1aa71c24bb531487ac899c7611242))
- Import a schema from the file an `override` writes it to, also in other plugins. ([#5102](https://github.com/kubb-labs/kubb/pull/5102), [`58340eb`](https://github.com/kubb-labs/kubb/commit/58340eb4e9942014fbd387a5960e2aee0cc43a0b))
  
  - Add `ctx.from(plugin).options(node)`, which returns the options a plugin writes a schema or operation with.
  - `ctx.from()`, `ctx.file()` and `resolver.imports()` follow a moved schema without a change in your plugin.
  
  ```diff
    // pluginZod({ override: [{ type: 'schemaName', pattern: '^Pet$', options: { output: { path: 'moved' } } }] })
  - import { petSchema } from './petSchema'
  + import { petSchema } from '../moved/petSchema'
  ```
- Import a schema in the printer handler that prints its name. `resolver.imports` works until v6. ([#5108](https://github.com/kubb-labs/kubb/pull/5108), [`4506e5b`](https://github.com/kubb-labs/kubb/commit/4506e5ba34b301733b271e3ec2a06376fb5724a8))
  
  - Keep the import from `ctx.from()` for a schema that the plugin's own `include` or `exclude` leaves out.
  - Write an import that a printer handler takes from `ctx.from()` as a relative path.
  
  ```diff
  - const imports = ctx.resolver.imports({ node, root: ctx.root, output })
  + const { name, import: schemaImport } = this.options.from().resolver.name(schemaName)
  + if (schemaImport) this.import(schemaImport)
  ```
- Read the build only through `ctx` in plugin code. `useKubb` and the functions like it work until v6. ([#5106](https://github.com/kubb-labs/kubb/pull/5106), [`258ced4`](https://github.com/kubb-labs/kubb/commit/258ced41103a0392046637ba26b01e36c966727f))
  
  - Pass `ctx` to every hook, with `ctx.getResolver(name)`, and `ctx.from(source)` to the printer factory.
  - Pass a plugin's own resolver to `resolver` in `provides`.
  - Warn once per plugin that still uses `useKubb`, `useConfig`, `getResolver`, `file`, `from` or `renderer`.
  
  ```diff
  - const resolver = useKubb().getResolver('plugin-ts')
  + const resolver = ctx.getResolver('plugin-ts')
  ```
- Return one object from `setup` with `kubb/kit`: `{ options }`, and for a plugin also its resolver, macros, printer and templates. ([#5091](https://github.com/kubb-labs/kubb/pull/5091), [`52bc4e0`](https://github.com/kubb-labs/kubb/commit/52bc4e0a0c3e39261d76ab6712388b6da793b063))
  
  - Warn once per plugin that still uses `addTemplate`, `setResolver` or another setup function. They work until v6.
  - Keep the user's options when `setup` returns nothing.
  - `Resolver.merge(own, options.resolver)` skips an unset resolver. An array in a plugin's `resolver` option warns until v6.
  
  ```diff
  - setResolver(resolver)
  - addTemplate(template)
  - return { prefix }
  + return { options: { prefix }, resolver, templates: [template] }
  ```
- Define a parser with its members directly on the definition, like a plugin. ([#5077](https://github.com/kubb-labs/kubb/pull/5077), [`59baf6c`](https://github.com/kubb-labs/kubb/commit/59baf6cab35f03e84bf1d193a866935a1b40995d))
  
  - Move what `build` returned to the definition.
  - Fail with `KUBB_INVALID_PLUGIN_OPTIONS` when a config lists an adapter or parser without calling it.
  - Deprecate `AdapterOasResolvedOptions`. Use `AdapterOas['resolvedOptions']`.
  
  ```diff
  - extNames: ['.txt'],
  + match: (file) => file.extname === '.txt',
  ```

#### Bug Fixes

- Point `ctx.from(plugin)` at the right schema when a macro gives one schema the name of another. ([#5103](https://github.com/kubb-labs/kubb/pull/5103), [`aaa2637`](https://github.com/kubb-labs/kubb/commit/aaa263712d14b96fc618842c0a46b87dea5cb8a0))

### @kubb/parser-ts

#### Features

- Define a parser with its members directly on the definition, like a plugin. ([#5077](https://github.com/kubb-labs/kubb/pull/5077), [`59baf6c`](https://github.com/kubb-labs/kubb/commit/59baf6cab35f03e84bf1d193a866935a1b40995d))
  
  - Move what `build` returned to the definition.
  - Fail with `KUBB_INVALID_PLUGIN_OPTIONS` when a config lists an adapter or parser without calling it.
  - Deprecate `AdapterOasResolvedOptions`. Use `AdapterOas['resolvedOptions']`.
  
  ```diff
  - extNames: ['.txt'],
  + match: (file) => file.extname === '.txt',
  ```

#### Bug Fixes

- Return one object from `setup` with `kubb/kit`: `{ options }`, and for a plugin also its resolver, macros, printer and templates. ([#5091](https://github.com/kubb-labs/kubb/pull/5091), [`52bc4e0`](https://github.com/kubb-labs/kubb/commit/52bc4e0a0c3e39261d76ab6712388b6da793b063))
  
  - Warn once per plugin that still uses `addTemplate`, `setResolver` or another setup function. They work until v6.
  - Keep the user's options when `setup` returns nothing.
  - `Resolver.merge(own, options.resolver)` skips an unset resolver. An array in a plugin's `resolver` option warns until v6.
  
  ```diff
  - setResolver(resolver)
  - addTemplate(template)
  - return { prefix }
  + return { options: { prefix }, resolver, templates: [template] }
  ```

### @kubb/plugin-barrel

#### Bug Fixes

- Read the build only through `ctx` in plugin code. `useKubb` and the functions like it work until v6. ([#5106](https://github.com/kubb-labs/kubb/pull/5106), [`258ced4`](https://github.com/kubb-labs/kubb/commit/258ced41103a0392046637ba26b01e36c966727f))
  
  - Pass `ctx` to every hook, with `ctx.getResolver(name)`, and `ctx.from(source)` to the printer factory.
  - Pass a plugin's own resolver to `resolver` in `provides`.
  - Warn once per plugin that still uses `useKubb`, `useConfig`, `getResolver`, `file`, `from` or `renderer`.
  
  ```diff
  - const resolver = useKubb().getResolver('plugin-ts')
  + const resolver = ctx.getResolver('plugin-ts')
  ```

### @kubb/renderer-jsx

#### Features

- Remove `@kubb/parser-md`. The default parsers are `parserTs()` and `parserTsx()`.
  
  - Remove `parserMd()` and its import from your config.
  - Write Markdown as text in `<Raw>`. `Callout`, `Frontmatter`, `Heading`, `List` and `Paragraph` are gone from `kubb/jsx`.
  - Kubb writes a `.md` file without its `banner`, `footer` and `file.meta.frontmatter`. ([#5083](https://github.com/kubb-labs/kubb/pull/5083), [`8347aca`](https://github.com/kubb-labs/kubb/commit/8347acaf2ebf59d4c7668b1dd7a5b6ace35edeb9))

#### Bug Fixes

- Import a schema in the printer handler that prints its name. `resolver.imports` works until v6. ([#5108](https://github.com/kubb-labs/kubb/pull/5108), [`4506e5b`](https://github.com/kubb-labs/kubb/commit/4506e5ba34b301733b271e3ec2a06376fb5724a8))
  
  - Keep the import from `ctx.from()` for a schema that the plugin's own `include` or `exclude` leaves out.
  - Write an import that a printer handler takes from `ctx.from()` as a relative path.
  
  ```diff
  - const imports = ctx.resolver.imports({ node, root: ctx.root, output })
  + const { name, import: schemaImport } = this.options.from().resolver.name(schemaName)
  + if (schemaImport) this.import(schemaImport)
  ```

### @kubb/schema-json

#### Features

- Add `@kubb/schema-json`, an experimental package that converts JSON Schema into Kubb schema nodes. ([#5088](https://github.com/kubb-labs/kubb/pull/5088), [`ed17063`](https://github.com/kubb-labs/kubb/commit/ed17063e8be95ff9c26fae986494e68587a4fdfc))
  
  ```ts
  const parser = createSchemaParser({ refs: createRefs({ document: schema }), definitions: schema.$defs })
  const pet = parser.parse({ schema, name: 'Pet' })
  ```

### kubb

#### Features

- Remove `@kubb/parser-md`. The default parsers are `parserTs()` and `parserTsx()`.
  
  - Remove `parserMd()` and its import from your config.
  - Write Markdown as text in `<Raw>`. `Callout`, `Frontmatter`, `Heading`, `List` and `Paragraph` are gone from `kubb/jsx`.
  - Kubb writes a `.md` file without its `banner`, `footer` and `file.meta.frontmatter`. ([#5083](https://github.com/kubb-labs/kubb/pull/5083), [`8347aca`](https://github.com/kubb-labs/kubb/commit/8347acaf2ebf59d4c7668b1dd7a5b6ace35edeb9))

### unplugin-kubb

#### Features

- Remove `@kubb/parser-md`. The default parsers are `parserTs()` and `parserTsx()`.
  
  - Remove `parserMd()` and its import from your config.
  - Write Markdown as text in `<Raw>`. `Callout`, `Frontmatter`, `Heading`, `List` and `Paragraph` are gone from `kubb/jsx`.
  - Kubb writes a `.md` file without its `banner`, `footer` and `file.meta.frontmatter`. ([#5083](https://github.com/kubb-labs/kubb/pull/5083), [`8347aca`](https://github.com/kubb-labs/kubb/commit/8347acaf2ebf59d4c7668b1dd7a5b6ace35edeb9))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.44.0 — Dec 26, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Telemetry sends anonymous failure details: where a diagnostic points and the error's class and Node.js code. A failed `kubb validate`, `kubb studio`, or config load sends its diagnostic. `KUBB_INPUT_NOT_FOUND` shows the file system error, such as `ENOENT`. ([#5065](https://github.com/kubb-labs/kubb/pull/5065), [`a3258c2`](https://github.com/kubb-labs/kubb/commit/a3258c2ac43a732b553cda7cfc722b37da358e2c))

### @kubb/cli

#### Features

- Telemetry changes:
  
  - `kubb telemetry status`, `enable`, and `disable` turn telemetry on or off for a machine.
  - `KUBB_TELEMETRY_DEBUG=1` prints the payload and sends nothing.
  - The notice prints once per machine.
  - New fields: the CI provider, package manager, CPU architecture, operation and schema counts, and one `kubb.step` event per format, lint, or `postGenerate` command.
  - Attributes follow the OpenTelemetry names, such as `process.runtime.name` and `os.type`. `kubb.errors` is now `kubb.error_codes`, `kubb.files_created` is `kubb.file_count`, `kubb.plugins` is one comma-joined string, and a failed run has `kubb.status: "failure"`. `kubb.version`, `kubb.node_version`, and `kubb.plugin.<name>` are removed. ([#5066](https://github.com/kubb-labs/kubb/pull/5066), [`60d1bfa`](https://github.com/kubb-labs/kubb/commit/60d1bfaed66719cf1c2e0c108db0b4402cf4b6c6))

#### Bug Fixes

- Draw the mascot in the CLI banner as Kubb's head from Kubb World, the game at kubb.dev/game. The head is now five rows tall instead of three and uses the game's exact colors in a 24-bit terminal, with xterm-256 codes elsewhere. ([#5061](https://github.com/kubb-labs/kubb/pull/5061), [`6146ab7`](https://github.com/kubb-labs/kubb/commit/6146ab723f876f4d86d0acc5daf98c414a262ab1))
- Telemetry sends anonymous failure details: where a diagnostic points and the error's class and Node.js code. A failed `kubb validate`, `kubb studio`, or config load sends its diagnostic. `KUBB_INPUT_NOT_FOUND` shows the file system error, such as `ENOENT`. ([#5065](https://github.com/kubb-labs/kubb/pull/5065), [`a3258c2`](https://github.com/kubb-labs/kubb/commit/a3258c2ac43a732b553cda7cfc722b37da358e2c))

### @kubb/core

#### Bug Fixes

- `kubb-lock.json` no longer changes when an unrelated dependency is updated. Its `inputs` hash now covers only Kubb, its plugins and adapters, and the formatter or linter set in `output.format` and `output.lint`. The first run after this update writes a new hash once. ([#5064](https://github.com/kubb-labs/kubb/pull/5064), [`7e9fe55`](https://github.com/kubb-labs/kubb/commit/7e9fe55834df7ae242b50d5bc2199b541b626b46))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.43.0 — Dec 23, 2026

### @kubb/adapter-oas

#### Features

- Add `macros` to `adapterOas()`, so one macro rewrites the schemas and operations every plugin reads. A custom adapter supports it by returning `macros` next to `parse`. ([#5051](https://github.com/kubb-labs/kubb/pull/5051), [`f88fb1d`](https://github.com/kubb-labs/kubb/commit/f88fb1d7d7e1115da2eff7a9ca1a4c7aec35168f))

#### Bug Fixes

- Update `@readme/openapi-parser` to 12.0.2, `@scalar/openapi-upgrader` to 0.5.10, `js-yaml` to 5.6.1, `tinyexec` to 1.6.0, and `tsdown` to 0.23.11. ([#5046](https://github.com/kubb-labs/kubb/pull/5046), [`7ba5130`](https://github.com/kubb-labs/kubb/commit/7ba513073b7d0b731689b17a6e86621793a95538))
- Update the bundled `openapi-types` to 13, so the exported OpenAPI types accept boolean schemas. A numeric server variable value, such as `default: 8443`, now reaches plugins as a string. ([#5048](https://github.com/kubb-labs/kubb/pull/5048), [`6556b12`](https://github.com/kubb-labs/kubb/commit/6556b12df87be8496177174a9f53cdc92132114e))

### @kubb/build

#### Bug Fixes

- Update `@readme/openapi-parser` to 12.0.2, `@scalar/openapi-upgrader` to 0.5.10, `js-yaml` to 5.6.1, `tinyexec` to 1.6.0, and `tsdown` to 0.23.11. ([#5046](https://github.com/kubb-labs/kubb/pull/5046), [`7ba5130`](https://github.com/kubb-labs/kubb/commit/7ba513073b7d0b731689b17a6e86621793a95538))

### @kubb/cli

#### Bug Fixes

- Update `@readme/openapi-parser` to 12.0.2, `@scalar/openapi-upgrader` to 0.5.10, `js-yaml` to 5.6.1, `tinyexec` to 1.6.0, and `tsdown` to 0.23.11. ([#5046](https://github.com/kubb-labs/kubb/pull/5046), [`7ba5130`](https://github.com/kubb-labs/kubb/commit/7ba513073b7d0b731689b17a6e86621793a95538))

### @kubb/core

#### Features

- Add `macros` to `adapterOas()`, so one macro rewrites the schemas and operations every plugin reads. A custom adapter supports it by returning `macros` next to `parse`. ([#5051](https://github.com/kubb-labs/kubb/pull/5051), [`f88fb1d`](https://github.com/kubb-labs/kubb/commit/f88fb1d7d7e1115da2eff7a9ca1a4c7aec35168f))
- Add `'bun'` to `output.format` and `output.lint`, which run `bun fmt` and `bun lint --fix` over the generated files. `'auto'` never picks it. ([#5057](https://github.com/kubb-labs/kubb/pull/5057), [`76437a5`](https://github.com/kubb-labs/kubb/commit/76437a5fce74ec2e1671fc5e76be538c3f70398e))

#### Bug Fixes

- Keep the files in `shared.path` when one of the specs that share it fails to parse. Before, `output.clean` emptied the directory, and the output of the failing config imported files that no longer existed. ([#5052](https://github.com/kubb-labs/kubb/pull/5052), [`798c569`](https://github.com/kubb-labs/kubb/commit/798c569c62d278e19ba2b7ab13b5f10a212cf870))
- Update `@readme/openapi-parser` to 12.0.2, `@scalar/openapi-upgrader` to 0.5.10, `js-yaml` to 5.6.1, `tinyexec` to 1.6.0, and `tsdown` to 0.23.11. ([#5046](https://github.com/kubb-labs/kubb/pull/5046), [`7ba5130`](https://github.com/kubb-labs/kubb/commit/7ba513073b7d0b731689b17a6e86621793a95538))

### @kubb/studio

#### Bug Fixes

- Update `@readme/openapi-parser` to 12.0.2, `@scalar/openapi-upgrader` to 0.5.10, `js-yaml` to 5.6.1, `tinyexec` to 1.6.0, and `tsdown` to 0.23.11. ([#5046](https://github.com/kubb-labs/kubb/pull/5046), [`7ba5130`](https://github.com/kubb-labs/kubb/commit/7ba513073b7d0b731689b17a6e86621793a95538))

### unplugin-kubb

#### Bug Fixes

- Support Rollup 5 by widening the `rollup` peer dependency range to `^3 || ^4 || ^5`. ([#5046](https://github.com/kubb-labs/kubb/pull/5046), [`7ba5130`](https://github.com/kubb-labs/kubb/commit/7ba513073b7d0b731689b17a6e86621793a95538))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.42.0 — Dec 18, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Update `@napi-rs/keyring` to 2.1.3, `@scalar/openapi-upgrader` to 0.5.8, and `unplugin` to 3.8.0. ([#5043](https://github.com/kubb-labs/kubb/pull/5043), [`6d07f18`](https://github.com/kubb-labs/kubb/commit/6d07f18ef7b2c210e540843cf4097905a612b439))

### @kubb/build

#### Features

- Builds now ship type declarations (`.d.mts` and `.d.cts`) next to the compiled `dist` files, so a package that imports a build gets its types. ([#5036](https://github.com/kubb-labs/kubb/pull/5036), [`a17f88c`](https://github.com/kubb-labs/kubb/commit/a17f88c6f731642cdb0b02f4d7673333c7c5dac1))

### @kubb/cli

#### Features

- `kubb generate` and Kubb Studio show a run the same way, as steps of one shared timeline. While a step runs, the spinner shows its count, and the live plugin table and file progress bar are gone. `@kubb/studio/protocol` exports `createTimeline`.
  
  The deprecated `kubb:hooks:*` and `kubb:hook:*` events are removed. Listen to `kubb:commands:*` and `kubb:command:*`, which carry the same payloads. ([#5041](https://github.com/kubb-labs/kubb/pull/5041), [`6f126b9`](https://github.com/kubb-labs/kubb/commit/6f126b9b2a8dc3c9c53c7db102b209208dd7e145))

#### Bug Fixes

- Update `@napi-rs/keyring` to 2.1.3, `@scalar/openapi-upgrader` to 0.5.8, and `unplugin` to 3.8.0. ([#5043](https://github.com/kubb-labs/kubb/pull/5043), [`6d07f18`](https://github.com/kubb-labs/kubb/commit/6d07f18ef7b2c210e540843cf4097905a612b439))

### @kubb/core

#### Features

- `kubb generate` and Kubb Studio show a run the same way, as steps of one shared timeline. While a step runs, the spinner shows its count, and the live plugin table and file progress bar are gone. `@kubb/studio/protocol` exports `createTimeline`.
  
  The deprecated `kubb:hooks:*` and `kubb:hook:*` events are removed. Listen to `kubb:commands:*` and `kubb:command:*`, which carry the same payloads. ([#5041](https://github.com/kubb-labs/kubb/pull/5041), [`6f126b9`](https://github.com/kubb-labs/kubb/commit/6f126b9b2a8dc3c9c53c7db102b209208dd7e145))

### @kubb/studio

#### Features

- Run events use 10 names in place of one per hook: `kubb:start`, `kubb:step:*`, `kubb:action:*`, `kubb:message`, `kubb:diagnostic`, and `kubb:result`. A step or action names itself in its payload, so a new step needs no new name.
  
  Breaking for readers of `@kubb/studio/protocol`:
  
  - The older names, such as `kubb:generation:start`, are gone.
  - `data` is one object, not a list.
  - `GenerationEvent*` exports are now `KubbEvent*`, and `generationEventTypes` is `kubbEventTypes`. ([#5042](https://github.com/kubb-labs/kubb/pull/5042), [`036f2a1`](https://github.com/kubb-labs/kubb/commit/036f2a1558aec86d14555f5b90bf605758d1c087))
- `kubb generate` and Kubb Studio show a run the same way, as steps of one shared timeline. While a step runs, the spinner shows its count, and the live plugin table and file progress bar are gone. `@kubb/studio/protocol` exports `createTimeline`.
  
  The deprecated `kubb:hooks:*` and `kubb:hook:*` events are removed. Listen to `kubb:commands:*` and `kubb:command:*`, which carry the same payloads. ([#5041](https://github.com/kubb-labs/kubb/pull/5041), [`6f126b9`](https://github.com/kubb-labs/kubb/commit/6f126b9b2a8dc3c9c53c7db102b209208dd7e145))

### unplugin-kubb

#### Bug Fixes

- Update `@napi-rs/keyring` to 2.1.3, `@scalar/openapi-upgrader` to 0.5.8, and `unplugin` to 3.8.0. ([#5043](https://github.com/kubb-labs/kubb/pull/5043), [`6d07f18`](https://github.com/kubb-labs/kubb/commit/6d07f18ef7b2c210e540843cf4097905a612b439))

### Contributors

Thanks to everyone who contributed to this release:

[@smeng9](https://github.com/smeng9), [@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.41.7 — Dec 15, 2026

### @kubb/cli

#### Bug Fixes

- Remove `kubb search` and `kubb list`. Find extensions on the [registry](https://kubb.dev/extensions), and run `kubb update` to see and apply updates. Kubb Studio's MCP tools `kubb_search_extensions` and `kubb_list_extensions` stay. ([#5030](https://github.com/kubb-labs/kubb/pull/5030), [`2c18a83`](https://github.com/kubb-labs/kubb/commit/2c18a83ab4014c4bb7710bb74c0052844f0f2eb6))
- `kubb studio list` and the other CLI tables now line up when a cell is colored. ([#5031](https://github.com/kubb-labs/kubb/pull/5031), [`efc6b05`](https://github.com/kubb-labs/kubb/commit/efc6b055e1eef66c3e311bb58189f720362723ef))
- Update `yuku` to 0.30.2. ([#5027](https://github.com/kubb-labs/kubb/pull/5027), [`b3a839e`](https://github.com/kubb-labs/kubb/commit/b3a839e08834ccfb3f49776d96c87c8814fcb021))

### @kubb/parser-ts

#### Bug Fixes

- Update `yuku` to 0.30.2. ([#5027](https://github.com/kubb-labs/kubb/pull/5027), [`b3a839e`](https://github.com/kubb-labs/kubb/commit/b3a839e08834ccfb3f49776d96c87c8814fcb021))

### @kubb/sandbox

#### Bug Fixes

- Update `unkernel` to 0.3.0-261211-8c60aa6. ([#5027](https://github.com/kubb-labs/kubb/pull/5027), [`b3a839e`](https://github.com/kubb-labs/kubb/commit/b3a839e08834ccfb3f49776d96c87c8814fcb021))

### @kubb/studio

#### Bug Fixes

- Update `yuku` to 0.30.2. ([#5027](https://github.com/kubb-labs/kubb/pull/5027), [`b3a839e`](https://github.com/kubb-labs/kubb/commit/b3a839e08834ccfb3f49776d96c87c8814fcb021))

### kubb

#### Bug Fixes

- Remove `kubb search` and `kubb list`. Find extensions on the [registry](https://kubb.dev/extensions), and run `kubb update` to see and apply updates. Kubb Studio's MCP tools `kubb_search_extensions` and `kubb_list_extensions` stay. ([#5030](https://github.com/kubb-labs/kubb/pull/5030), [`2c18a83`](https://github.com/kubb-labs/kubb/commit/2c18a83ab4014c4bb7710bb74c0052844f0f2eb6))

### unplugin-kubb

#### Bug Fixes

- Update `yuku` to 0.30.2. ([#5027](https://github.com/kubb-labs/kubb/pull/5027), [`b3a839e`](https://github.com/kubb-labs/kubb/commit/b3a839e08834ccfb3f49776d96c87c8814fcb021))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.41.6 — Dec 14, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Update `@readme/openapi-parser` to 12, and other runtime dependencies to their latest minor and patch versions. ([#5014](https://github.com/kubb-labs/kubb/pull/5014), [`2e6b6be`](https://github.com/kubb-labs/kubb/commit/2e6b6be1ffbc82852d1e1e674a4317e0c26eb6e4))
- Read a `oneOf` or `anyOf` of `const` and `title` members as a named enum in OpenAPI 3.2 documents too. ([#5007](https://github.com/kubb-labs/kubb/pull/5007), [`f46f6ed`](https://github.com/kubb-labs/kubb/commit/f46f6ed0e34b6e73935a711fe9f3a814cca7dbf2))

### @kubb/ast

#### Bug Fixes

- Remove the unused `ast.json` namespace and its `@kubb/ast/json` export. ([#5007](https://github.com/kubb-labs/kubb/pull/5007), [`f46f6ed`](https://github.com/kubb-labs/kubb/commit/f46f6ed0e34b6e73935a711fe9f3a814cca7dbf2))

### @kubb/build

#### Bug Fixes

- Update `@readme/openapi-parser` to 12, and other runtime dependencies to their latest minor and patch versions. ([#5014](https://github.com/kubb-labs/kubb/pull/5014), [`2e6b6be`](https://github.com/kubb-labs/kubb/commit/2e6b6be1ffbc82852d1e1e674a4317e0c26eb6e4))

### @kubb/cli

#### Bug Fixes

- Make `kubb add` add only the ids you pass, and warn about a required plugin the config lacks instead of adding it. ([#5010](https://github.com/kubb-labs/kubb/pull/5010), [`9c0756e`](https://github.com/kubb-labs/kubb/commit/9c0756e4c7f615b7405c00fab71feb21e8ea9e50))
  
  ```diff
  - kubb add plugin-zod             # also added plugin-ts
  + kubb add plugin-ts plugin-zod   # name both
  ```
- Remove the `html` reporter. `--reporter` now takes `cli`, `json`, and `file`.
  
  - Remove `needsPluginFiles` from `createReporter` and `pluginFiles` from `GenerationResult`, which only the `html` reporter used. ([#5011](https://github.com/kubb-labs/kubb/pull/5011), [`c2218a7`](https://github.com/kubb-labs/kubb/commit/c2218a7ec6c6c63ac8a8b80f0719089ffd7e4cd2))
- Remove reporters. Kubb prints a rich view in a terminal and plain text in CI and for AI agents. ([#5012](https://github.com/kubb-labs/kubb/pull/5012), [`986a14c`](https://github.com/kubb-labs/kubb/commit/986a14c512afb3ffe52c5bba36739840c497e6fe))
  
  - Remove `--reporter` from `kubb generate` and `kubb validate`, with the JSON report and the `.kubb` log file.
  - Remove `createReporter`, `cliReporter`, `jsonReporter`, and the `Reporter` types from `@kubb/core`. `printSummary` prints one config's summary.
  - To upgrade, drop `reporters` from your config and `--reporter` from your scripts.
  
  ```diff
    export default defineConfig({
      input: './openapi.yaml',
  -   reporters: [],
    })
  ```
- Remove the `kubb self-update` command. Update Kubb with your own package manager instead. ([#5009](https://github.com/kubb-labs/kubb/pull/5009), [`498708c`](https://github.com/kubb-labs/kubb/commit/498708ca40ed3d32e9153116f740f673cdb68932))
  
  ```diff
  - Update available: v5.40.0 → v5.41.5. Run kubb self-update to update.
  + Update available: v5.40.0 → v5.41.5. Update the kubb package, then run kubb update.
  ```
- Name `kubb_start_runner` as the MCP tool that gives a new Kubb Studio pairing code, in the help for an expired code and in the diagnostic's fix. Kubb Studio folded `kubb_pair_runner` into it. ([#5013](https://github.com/kubb-labs/kubb/pull/5013), [`c347fff`](https://github.com/kubb-labs/kubb/commit/c347fffd4b252c0c3d754b0f1c68dd34ca7ca75d))
- Update `@readme/openapi-parser` to 12, and other runtime dependencies to their latest minor and patch versions. ([#5014](https://github.com/kubb-labs/kubb/pull/5014), [`2e6b6be`](https://github.com/kubb-labs/kubb/commit/2e6b6be1ffbc82852d1e1e674a4317e0c26eb6e4))
- Make `kubb remove` refuse only a plugin that another plugin lists in `dependencies`, not the only provider of a capability. ([#5010](https://github.com/kubb-labs/kubb/pull/5010), [`9c0756e`](https://github.com/kubb-labs/kubb/commit/9c0756e4c7f615b7405c00fab71feb21e8ea9e50))
- Remove the deprecated `--allow-install`, `--allow-save-input`, and `--allow-read-ast` flags from `kubb studio`. ([#5010](https://github.com/kubb-labs/kubb/pull/5010), [`9c0756e`](https://github.com/kubb-labs/kubb/commit/9c0756e4c7f615b7405c00fab71feb21e8ea9e50))
  
  ```diff
  - kubb studio --allow-install --allow-save-input --allow-read-ast
  + kubb studio --allow-add --allow-input-edit --allow-read-input
  ```
- Stop `kubb update` from offering to regenerate after the install. Run `kubb generate` afterward. ([#5010](https://github.com/kubb-labs/kubb/pull/5010), [`9c0756e`](https://github.com/kubb-labs/kubb/commit/9c0756e4c7f615b7405c00fab71feb21e8ea9e50))
- Simplify `kubb generate --watch`: a rebuild prints its time, and Ctrl+C stops watching instead of the `r` and `q` keys. ([#5010](https://github.com/kubb-labs/kubb/pull/5010), [`9c0756e`](https://github.com/kubb-labs/kubb/commit/9c0756e4c7f615b7405c00fab71feb21e8ea9e50))

### @kubb/core

#### Bug Fixes

- Remove the `html` reporter. `--reporter` now takes `cli`, `json`, and `file`.
  
  - Remove `needsPluginFiles` from `createReporter` and `pluginFiles` from `GenerationResult`, which only the `html` reporter used. ([#5011](https://github.com/kubb-labs/kubb/pull/5011), [`c2218a7`](https://github.com/kubb-labs/kubb/commit/c2218a7ec6c6c63ac8a8b80f0719089ffd7e4cd2))
- Remove reporters. Kubb prints a rich view in a terminal and plain text in CI and for AI agents. ([#5012](https://github.com/kubb-labs/kubb/pull/5012), [`986a14c`](https://github.com/kubb-labs/kubb/commit/986a14c512afb3ffe52c5bba36739840c497e6fe))
  
  - Remove `--reporter` from `kubb generate` and `kubb validate`, with the JSON report and the `.kubb` log file.
  - Remove `createReporter`, `cliReporter`, `jsonReporter`, and the `Reporter` types from `@kubb/core`. `printSummary` prints one config's summary.
  - To upgrade, drop `reporters` from your config and `--reporter` from your scripts.
  
  ```diff
    export default defineConfig({
      input: './openapi.yaml',
  -   reporters: [],
    })
  ```
- Remove the `kubb self-update` command. Update Kubb with your own package manager instead. ([#5009](https://github.com/kubb-labs/kubb/pull/5009), [`498708c`](https://github.com/kubb-labs/kubb/commit/498708ca40ed3d32e9153116f740f673cdb68932))
  
  ```diff
  - Update available: v5.40.0 → v5.41.5. Run kubb self-update to update.
  + Update available: v5.40.0 → v5.41.5. Update the kubb package, then run kubb update.
  ```
- Name `kubb_start_runner` as the MCP tool that gives a new Kubb Studio pairing code, in the help for an expired code and in the diagnostic's fix. Kubb Studio folded `kubb_pair_runner` into it. ([#5013](https://github.com/kubb-labs/kubb/pull/5013), [`c347fff`](https://github.com/kubb-labs/kubb/commit/c347fffd4b252c0c3d754b0f1c68dd34ca7ca75d))
- Update `@readme/openapi-parser` to 12, and other runtime dependencies to their latest minor and patch versions. ([#5014](https://github.com/kubb-labs/kubb/pull/5014), [`2e6b6be`](https://github.com/kubb-labs/kubb/commit/2e6b6be1ffbc82852d1e1e674a4317e0c26eb6e4))

### @kubb/parser-ts

#### Bug Fixes

- Update `@readme/openapi-parser` to 12, and other runtime dependencies to their latest minor and patch versions. ([#5014](https://github.com/kubb-labs/kubb/pull/5014), [`2e6b6be`](https://github.com/kubb-labs/kubb/commit/2e6b6be1ffbc82852d1e1e674a4317e0c26eb6e4))

### @kubb/studio

#### Bug Fixes

- Update `@readme/openapi-parser` to 12, and other runtime dependencies to their latest minor and patch versions. ([#5014](https://github.com/kubb-labs/kubb/pull/5014), [`2e6b6be`](https://github.com/kubb-labs/kubb/commit/2e6b6be1ffbc82852d1e1e674a4317e0c26eb6e4))

### kubb

#### Bug Fixes

- Remove the `html` reporter. `--reporter` now takes `cli`, `json`, and `file`.
  
  - Remove `needsPluginFiles` from `createReporter` and `pluginFiles` from `GenerationResult`, which only the `html` reporter used. ([#5011](https://github.com/kubb-labs/kubb/pull/5011), [`c2218a7`](https://github.com/kubb-labs/kubb/commit/c2218a7ec6c6c63ac8a8b80f0719089ffd7e4cd2))
- Remove reporters. Kubb prints a rich view in a terminal and plain text in CI and for AI agents. ([#5012](https://github.com/kubb-labs/kubb/pull/5012), [`986a14c`](https://github.com/kubb-labs/kubb/commit/986a14c512afb3ffe52c5bba36739840c497e6fe))
  
  - Remove `--reporter` from `kubb generate` and `kubb validate`, with the JSON report and the `.kubb` log file.
  - Remove `createReporter`, `cliReporter`, `jsonReporter`, and the `Reporter` types from `@kubb/core`. `printSummary` prints one config's summary.
  - To upgrade, drop `reporters` from your config and `--reporter` from your scripts.
  
  ```diff
    export default defineConfig({
      input: './openapi.yaml',
  -   reporters: [],
    })
  ```

### unplugin-kubb

#### Bug Fixes

- Remove reporters. Kubb prints a rich view in a terminal and plain text in CI and for AI agents. ([#5012](https://github.com/kubb-labs/kubb/pull/5012), [`986a14c`](https://github.com/kubb-labs/kubb/commit/986a14c512afb3ffe52c5bba36739840c497e6fe))
  
  - Remove `--reporter` from `kubb generate` and `kubb validate`, with the JSON report and the `.kubb` log file.
  - Remove `createReporter`, `cliReporter`, `jsonReporter`, and the `Reporter` types from `@kubb/core`. `printSummary` prints one config's summary.
  - To upgrade, drop `reporters` from your config and `--reporter` from your scripts.
  
  ```diff
    export default defineConfig({
      input: './openapi.yaml',
  -   reporters: [],
    })
  ```
- Update `@readme/openapi-parser` to 12, and other runtime dependencies to their latest minor and patch versions. ([#5014](https://github.com/kubb-labs/kubb/pull/5014), [`2e6b6be`](https://github.com/kubb-labs/kubb/commit/2e6b6be1ffbc82852d1e1e674a4317e0c26eb6e4))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.41.5 — Dec 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- In OpenAPI 3.1, a base schema with a `discriminator` mapping now types its discriminator property as the mapped values plus its own schema name, such as `'circle' | 'Base'`. The base stays valid on its own. Children that extend it through `allOf` stay narrowed to their own values. Output for Swagger 2.0 and OpenAPI 3.0 documents does not change. ([#5000](https://github.com/kubb-labs/kubb/pull/5000), [`81af40a`](https://github.com/kubb-labs/kubb/commit/81af40a64871bc637104892592caf512b592a1ca))
- Clean up how `@kubb/adapter-oas` reads older specs. The loader now removes a boolean `exclusiveMinimum` or `exclusiveMaximum` from a loaded document, and adds `null` to the `enum` of a nullable schema from a Swagger 2.0 or OpenAPI 3.0 document. The schema converters no longer check the document version for enums. Generated output does not change, except for an empty `enum` on a nullable schema in such a document, which now holds `null`. ([#5001](https://github.com/kubb-labs/kubb/pull/5001), [`f6110e1`](https://github.com/kubb-labs/kubb/commit/f6110e13d0cc43e7c5576994ec4e4fdccb5abcec))
- Kubb now reports the `KUBB_INFERRED_TYPE` warning, with the schema name, when a schema has no `type` and Kubb infers a string or number from keywords such as `minLength`, `pattern`, `minimum`, or `contentMediaType`. Add `type` to the schema to silence it. ([#5000](https://github.com/kubb-labs/kubb/pull/5000), [`81af40a`](https://github.com/kubb-labs/kubb/commit/81af40a64871bc637104892592caf512b592a1ca))

### @kubb/core

#### Bug Fixes

- Kubb now reports the `KUBB_INFERRED_TYPE` warning, with the schema name, when a schema has no `type` and Kubb infers a string or number from keywords such as `minLength`, `pattern`, `minimum`, or `contentMediaType`. Add `type` to the schema to silence it. ([#5000](https://github.com/kubb-labs/kubb/pull/5000), [`81af40a`](https://github.com/kubb-labs/kubb/commit/81af40a64871bc637104892592caf512b592a1ca))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.41.4 — Dec 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Keep `format`, length, range and item-count keywords next to a `$ref`, or next to a one-member `allOf` around one, when the target is a plain string, number or array schema. The keywords merge into the target, as they already do for a component that is a `$ref` with keywords, so plugins such as `@kubb/plugin-zod` print them instead of dropping them. This follows the spec: OpenAPI 3.1 applies keywords next to a `$ref`, and every version applies them next to `allOf`. In Swagger 2.0 and OpenAPI 3.0 documents, keywords next to a bare `$ref` stay ignored. ([#4999](https://github.com/kubb-labs/kubb/pull/4999), [`c0f86ed`](https://github.com/kubb-labs/kubb/commit/c0f86ed223c89afadcb54bfd6d4b44a8a43b51a1))
  
  ```diff
  - name: textSchema.optional(),
  + name: z.string().max(10).regex(/^[a-z]+$/).optional(),
  ```
- Fix `Maximum call stack size exceeded` in 5.41.3 for a discriminated union whose member includes the same union, such as an `And` filter whose `matches` lists every filter. In `preserve` mode, a member that refers back to a definition that is still being read keeps its schema as written. ([#4997](https://github.com/kubb-labs/kubb/pull/4997), [`aef7369`](https://github.com/kubb-labs/kubb/commit/aef7369262f0cf5cefa22a734a4eb172371bec3a))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.41.3 — Dec 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- In `preserve` mode, a union member whose discriminator is optional now makes it required with the member's own enum, such as `Sedan & { type: SedanTypeEnum }` for `enums: 'root'`. Since 5.41.0, every member was typed with one shared `TypeEnum` that held only the first member's value, so `SUV` was typed `type: 'Sedan'`. With plugin-ts `enum: { type: 'enum' }` or `'constEnum'`, a literal on the copy was also `never`, because `Sedan.type` is a different enum. A member that already requires the discriminator, for example through a base schema it includes, is no longer intersected with a copy, so `Car` prints as `Sedan | SUV`.
  
  An enum declared next to `allOf`, such as `type: { enum: [SUV] }` on a schema that extends `Vehicle`, is now named after its schema (`SUVTypeEnum`) for `enums: 'root'`. Before, every such schema shared one `TypeEnum` that held only the first schema's value, so `SUV` accepted only `'Sedan'`. ([#4994](https://github.com/kubb-labs/kubb/pull/4994), [`211e9e5`](https://github.com/kubb-labs/kubb/commit/211e9e58908880a3250a93aa87509fc6f09f1728))
- A `propertyNames` schema without a `type` now parses as a string key, so `plugin-zod` prints `z.record(z.string(), …)` instead of `z.record(z.unknown(), …)`, which fails Zod 4 type checking. ([#4994](https://github.com/kubb-labs/kubb/pull/4994), [`211e9e5`](https://github.com/kubb-labs/kubb/commit/211e9e58908880a3250a93aa87509fc6f09f1728))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.41.2 — Dec 10, 2026

### @kubb/adapter-oas

#### Bug Fixes

- With `discriminator: 'propagate'`, a discriminator child that is only a single-member `allOf`, such as `allOf: [{ $ref: Target }]`, now gets its discriminant. `@kubb/plugin-ts` prints it as `Target & { type: 'two' }` instead of a plain `Target` alias. The shared `Target` schema stays as it is. ([#4992](https://github.com/kubb-labs/kubb/pull/4992), [`9b755b5`](https://github.com/kubb-labs/kubb/commit/9b755b5e1837e1ba7ac276cab44aef6baaae6d47))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.41.1 — Dec 10, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Errors about a URL `input` no longer include its query string or fragment, so the signature of a presigned URL, such as the one Kubb Studio gives a runner, stays out of logs. Kubb still fetches the full URL. ([#4988](https://github.com/kubb-labs/kubb/pull/4988), [`ab2553e`](https://github.com/kubb-labs/kubb/commit/ab2553e6e1efb37f3ef2b2e08e13052f5e1aadba))
- Running `kubb` locally with a Kubb Studio S3 `input` (`s3+<bucket id>/<key>`) now fails with a clear error. That input only works in runs Studio starts, so run it from Studio or point `input` at a file or URL. ([#4990](https://github.com/kubb-labs/kubb/pull/4990), [`b2db17e`](https://github.com/kubb-labs/kubb/commit/b2db17e14e3bff303447c2d3cbde7399b79c400c))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.41.0 — Dec 10, 2026

### @kubb/adapter-oas

#### Bug Fixes

- In `preserve` mode, a union member whose schema already pins the discriminator to its mapped values is no longer intersected with the same literal. ([#4985](https://github.com/kubb-labs/kubb/pull/4985), [`7a50941`](https://github.com/kubb-labs/kubb/commit/7a50941a96341d5bac01d5c9d3d09368b6e30b0b))
  
  - With plugin-ts printing enums as TypeScript `enum`, that intersection was `never`.
  - Plugins print such a member as its own schema, such as `z.discriminatedUnion('petType', [catSchema, dogSchema])`.
  - A member whose enum also allows values outside its mapping, such as a shared `PetType`, is still intersected. Its discriminant now links that enum through `memberOf`, so plugin-ts can print `PetType.cat`.
  
  ```diff
  - export type Pet = Cat & { petType: 'cat' } | Dog & { petType: 'dog' }
  + export type Pet = Cat | Dog
  ```
- An enum node can name the referenced enum its values belong to, through `memberOf`.
  
  - In `preserve` mode, `@kubb/adapter-oas` sets it on a discriminant when the member types the discriminator property with an enum `$ref` that holds every mapped value, such as a shared `PetType`.
  - `macroDiscriminatorEnum` takes a `memberOf` option and passes it to the enum it builds.
  - The import graph does not walk `memberOf`, so a plugin that prints the literal imports nothing new. A plugin that prints the enum member, such as plugin-ts with `enum: { type: 'enum' }`, imports the enum itself. ([#4985](https://github.com/kubb-labs/kubb/pull/4985), [`7a50941`](https://github.com/kubb-labs/kubb/commit/7a50941a96341d5bac01d5c9d3d09368b6e30b0b))

### @kubb/ast

#### Bug Fixes

- An enum node can name the referenced enum its values belong to, through `memberOf`.
  
  - In `preserve` mode, `@kubb/adapter-oas` sets it on a discriminant when the member types the discriminator property with an enum `$ref` that holds every mapped value, such as a shared `PetType`.
  - `macroDiscriminatorEnum` takes a `memberOf` option and passes it to the enum it builds.
  - The import graph does not walk `memberOf`, so a plugin that prints the literal imports nothing new. A plugin that prints the enum member, such as plugin-ts with `enum: { type: 'enum' }`, imports the enum itself. ([#4985](https://github.com/kubb-labs/kubb/pull/4985), [`7a50941`](https://github.com/kubb-labs/kubb/commit/7a50941a96341d5bac01d5c9d3d09368b6e30b0b))

### @kubb/cli

#### Features

- `kubb studio build` prints two install commands: `Use` for the build's version, such as `npm i https://kubb.studio/packages/@acme/api/-/api-1.2.0.tgz`, and `Latest` for the latest release of the package. The `--json` output adds `versionUrl` next to `url`. A pull request preview, whose `url` is already its version URL, and a build without a name or a version print one command. The CLI builds the version URL itself, so it needs a Kubb Studio that serves `/packages/{name}/-/{name}-{version}.tgz`. ([#4979](https://github.com/kubb-labs/kubb/pull/4979), [`fbd3845`](https://github.com/kubb-labs/kubb/commit/fbd3845d05caa9c5ca1a8bcefc785328f55c0d49))
- `kubb init`, `kubb add`, and `kubb remove` read `requires` and `provides` from `kubb-extension.json`.
  
  - `kubb init` reports when a chosen plugin requires a capability, such as `types`, that no chosen plugin provides with its default options. The message names the plugins that provide it.
  - `kubb add` offers to add a plugin that provides the capability by default when no plugin in the config can provide it. It notes a plugin in the config that needs an option to provide it, and reports a capability that no plugin provides.
  - `kubb add` adds a plugin that provides a capability before the plugins that require it, and `kubb remove` removes it after them.
  - `kubb remove` refuses to remove the only plugin in the config that can provide a capability another plugin requires. The message names the capability. ([#4972](https://github.com/kubb-labs/kubb/pull/4972), [`3ce1180`](https://github.com/kubb-labs/kubb/commit/3ce1180589ecd23498ef3bf094bf4cf81d19d235))

#### Bug Fixes

- Durations in the CLI output, the reporters, and the HTML report now read in the largest fitting unit with `pretty-ms`, such as `1.5s`, `36s`, or `2m 34s`. Before, a duration read as `1.50s` or `2m 34.6s`, and the HTML report showed milliseconds only, such as `154,636ms`. ([#4978](https://github.com/kubb-labs/kubb/pull/4978), [`30aa382`](https://github.com/kubb-labs/kubb/commit/30aa382e8ca74bd098b761c196726c781d8b258b))

### @kubb/core

#### Features

- `kubb-extension.json` takes `provides` and `requires`. An extension lists the capabilities it gives the other extensions in `provides`, such as `[{ "name": "types" }]`, with an optional `when` for the option values the capability depends on. An extension that needs one from any provider lists its name in `requires`. Use them over `dependencies` when more than one extension can fill the need, such as operation types from `plugin-ts` or from `plugin-zod` with `inferred`. ([#4971](https://github.com/kubb-labs/kubb/pull/4971), [`a03f240`](https://github.com/kubb-labs/kubb/commit/a03f240522f0612035257d1f39c5288fb47a484e))

#### Bug Fixes

- The `KUBB_RENDER_FAILED` help says to set `jsxImportSource` to `kubb/jsx`, the entry the docs use, or to `@kubb/renderer-jsx` without the `kubb` package. The `KUBB_DEPRECATED` cause names schemas only, since operations are never reported.
  
  Doc comments state the real defaults: `root` is the config file's folder, or the folder above `.config/` or `configs/`, and `process.cwd()` for `createKubb` without a config file. A resolver's `file.path` resolves against the root output directory, not the project root. ([#4983](https://github.com/kubb-labs/kubb/pull/4983), [`1eeca9f`](https://github.com/kubb-labs/kubb/commit/1eeca9f0f39868dec2be29ae183a320da73a5b38))
- Durations in the CLI output, the reporters, and the HTML report now read in the largest fitting unit with `pretty-ms`, such as `1.5s`, `36s`, or `2m 34s`. Before, a duration read as `1.50s` or `2m 34.6s`, and the HTML report showed milliseconds only, such as `154,636ms`. ([#4978](https://github.com/kubb-labs/kubb/pull/4978), [`30aa382`](https://github.com/kubb-labs/kubb/commit/30aa382e8ca74bd098b761c196726c781d8b258b))

### @kubb/kit

#### Features

- `kubb-extension.json` takes `provides` and `requires`. An extension lists the capabilities it gives the other extensions in `provides`, such as `[{ "name": "types" }]`, with an optional `when` for the option values the capability depends on. An extension that needs one from any provider lists its name in `requires`. Use them over `dependencies` when more than one extension can fill the need, such as operation types from `plugin-ts` or from `plugin-zod` with `inferred`. ([#4971](https://github.com/kubb-labs/kubb/pull/4971), [`a03f240`](https://github.com/kubb-labs/kubb/commit/a03f240522f0612035257d1f39c5288fb47a484e))

#### Bug Fixes

- The `KUBB_RENDER_FAILED` help says to set `jsxImportSource` to `kubb/jsx`, the entry the docs use, or to `@kubb/renderer-jsx` without the `kubb` package. The `KUBB_DEPRECATED` cause names schemas only, since operations are never reported.
  
  Doc comments state the real defaults: `root` is the config file's folder, or the folder above `.config/` or `configs/`, and `process.cwd()` for `createKubb` without a config file. A resolver's `file.path` resolves against the root output directory, not the project root. ([#4983](https://github.com/kubb-labs/kubb/pull/4983), [`1eeca9f`](https://github.com/kubb-labs/kubb/commit/1eeca9f0f39868dec2be29ae183a320da73a5b38))
- An enum node can name the referenced enum its values belong to, through `memberOf`.
  
  - In `preserve` mode, `@kubb/adapter-oas` sets it on a discriminant when the member types the discriminator property with an enum `$ref` that holds every mapped value, such as a shared `PetType`.
  - `macroDiscriminatorEnum` takes a `memberOf` option and passes it to the enum it builds.
  - The import graph does not walk `memberOf`, so a plugin that prints the literal imports nothing new. A plugin that prints the enum member, such as plugin-ts with `enum: { type: 'enum' }`, imports the enum itself. ([#4985](https://github.com/kubb-labs/kubb/pull/4985), [`7a50941`](https://github.com/kubb-labs/kubb/commit/7a50941a96341d5bac01d5c9d3d09368b6e30b0b))

### @kubb/renderer-jsx

#### Bug Fixes

- The `KUBB_RENDER_FAILED` help says to set `jsxImportSource` to `kubb/jsx`, the entry the docs use, or to `@kubb/renderer-jsx` without the `kubb` package. The `KUBB_DEPRECATED` cause names schemas only, since operations are never reported.
  
  Doc comments state the real defaults: `root` is the config file's folder, or the folder above `.config/` or `configs/`, and `process.cwd()` for `createKubb` without a config file. A resolver's `file.path` resolves against the root output directory, not the project root. ([#4983](https://github.com/kubb-labs/kubb/pull/4983), [`1eeca9f`](https://github.com/kubb-labs/kubb/commit/1eeca9f0f39868dec2be29ae183a320da73a5b38))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.40.1 — Dec 9, 2026

### @kubb/sandbox

#### Bug Fixes

- Fix a second `kubb add` in the browser sandbox, which failed with `npm error code E503`. npm asks again for a package in its cache with `If-None-Match`, and the npm registry refuses the CORS preflight a browser sends for that header. The runner in the sandbox build now serves the npm registry on guest port 7002 and hands each request on without its headers, as it does for the Kubb registry. ([#4969](https://github.com/kubb-labs/kubb/pull/4969), [`18a2587`](https://github.com/kubb-labs/kubb/commit/18a2587db8997ae9f76abf5cd9e9c331b7b559d7))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.40.0 — Dec 9, 2026

### @kubb/cli

#### Features

- `kubb studio build` reads `KUBB_BUILD_PATH`, a folder to load `@kubb/build` from when the project has none installed. The Kubb GitHub Action uses it to install `@kubb/build` itself, so a project no longer needs it as a devDependency for CI builds. ([#4966](https://github.com/kubb-labs/kubb/pull/4966), [`1717a5e`](https://github.com/kubb-labs/kubb/commit/1717a5e0872417b280b21995bf06e658474b4348))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.39.1 — Dec 9, 2026

### @kubb/studio

#### Bug Fixes

- Resolve a config's relative `root` from the runner's project folder in a Studio build run. The Docker runner starts in `/kubb/runner` while the project is in `/kubb/runner/data`, so a build looked for `input` in the wrong folder and failed with "Cannot read the file set as `input`". ([#4964](https://github.com/kubb-labs/kubb/pull/4964), [`ab901c7`](https://github.com/kubb-labs/kubb/commit/ab901c704ab097036e69abee43771b22b64af871))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.39.0 — Dec 9, 2026

### @kubb/sandbox

#### Features

- Add `@kubb/sandbox`, which restores Kubb's browser sandbox in a browser tab with the Kubb runner already running. It downloads the sandbox build of its own version, so Kubb Studio needs no Unkernel version or sandbox folder of its own. `saveExtension()` keeps an added extension on the device by its package name and version, and the next start restores it in about a second instead of installing it again. ([#4960](https://github.com/kubb-labs/kubb/pull/4960), [`ff9ef03`](https://github.com/kubb-labs/kubb/commit/ff9ef03248a0efdb3b0dfcd4f15213b31e755dae))
  
  ```ts
  import { createSandbox } from '@kubb/sandbox'
  
  const sandbox = createSandbox({ baseUrl: '/sandbox' })
  const connection = await sandbox.start({ report: { step: () => {}, download: () => {}, line: console.info } })
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.38.0 — Dec 9, 2026

### @kubb/build

#### Features

- New package that creates Kubb Studio builds. `createBuild(options)` returns a build with three steps: `generate()` for the files, `pack()` for the npm tarball, and `publish()`, which uploads the tarball to Studio and runs the earlier steps when needed. `kubb studio build` calls `publish()`.
  
  `@kubb/build` depends on a tsdown version that Kubb pins, and compiles the build's `dist` files with it. A project no longer needs tsdown in its dependencies or on `PATH` to publish a build. ([#4955](https://github.com/kubb-labs/kubb/pull/4955), [`cf98823`](https://github.com/kubb-labs/kubb/commit/cf9882307c7367dd0349e00eeecedbde716773a6))
- `kubb studio build` works outside CI, and every build belongs to a Studio project. ([#4957](https://github.com/kubb-labs/kubb/pull/4957), [`8d17f42`](https://github.com/kubb-labs/kubb/commit/8d17f4229adf468c62544db7950e5324c50e1bf2))
  
  - `kubb studio build` also runs outside CI. It still needs `KUBB_TOKEN`, a CI token for the project.
  - Studio names the package after the project. `--name` is removed, and the `name` in `package.json` is no longer read.
  - New `--bump patch|minor|major`. The version comes from `--package-version`, then `--bump`, then `version` in `package.json` in a project with semver versions, then a patch bump, or the next date version in a project with date versions. Studio refuses a version that is not valid semver, already exists, or is not higher than the last release, and `--bump` in a project with date versions. The CLI then exits with Studio's message.
  - A CI token must name a project. Create one under Settings, Integrations, CI, and replace `KUBB_TOKEN`.
  - `@kubb/build` drops `packageName`, makes `version` optional, and adds `bump` and `packageJsonVersion`. `pack()` returns a tarball named `kubb-build@0.0.0`, which Studio renames on upload.
  - When a CI runner belongs to another project, the CLI shows Studio's message, which asks for a token of that project or another `--id`.
  
  ```diff
  - kubb studio build --name @acme/api --package-version 1.2.0
  + kubb studio build --package-version 1.2.0
  ```

### @kubb/cli

#### Features

- `kubb studio build` works outside CI, and every build belongs to a Studio project. ([#4957](https://github.com/kubb-labs/kubb/pull/4957), [`8d17f42`](https://github.com/kubb-labs/kubb/commit/8d17f4229adf468c62544db7950e5324c50e1bf2))
  
  - `kubb studio build` also runs outside CI. It still needs `KUBB_TOKEN`, a CI token for the project.
  - Studio names the package after the project. `--name` is removed, and the `name` in `package.json` is no longer read.
  - New `--bump patch|minor|major`. The version comes from `--package-version`, then `--bump`, then `version` in `package.json` in a project with semver versions, then a patch bump, or the next date version in a project with date versions. Studio refuses a version that is not valid semver, already exists, or is not higher than the last release, and `--bump` in a project with date versions. The CLI then exits with Studio's message.
  - A CI token must name a project. Create one under Settings, Integrations, CI, and replace `KUBB_TOKEN`.
  - `@kubb/build` drops `packageName`, makes `version` optional, and adds `bump` and `packageJsonVersion`. `pack()` returns a tarball named `kubb-build@0.0.0`, which Studio renames on upload.
  - When a CI runner belongs to another project, the CLI shows Studio's message, which asks for a token of that project or another `--id`.
  
  ```diff
  - kubb studio build --name @acme/api --package-version 1.2.0
  + kubb studio build --package-version 1.2.0
  ```
- Kubb Studio calls snapshots builds now. `kubb studio snapshot` is now `kubb studio build`, with the same flags. The old command is removed, with no alias.
  
  ```diff
  - npx kubb studio snapshot --json
  + npx kubb studio build --json
  ```
  
  - The `--json` output names the package URL `buildIdUrl` instead of `snapshotIdUrl`. Every other field stays the same.
  - The upload goes to `POST /v1/builds` and polls `GET /v1/builds/{id}`, and reads `{ build }` from the response. The tarball part is named `build.tgz`.
  - `@kubb/studio` drops `createSnapshot` and `createSnapshotPackage`. Use `createBuild` from the new `@kubb/build` package instead.
  - `@kubb/studio/protocol` renames `MAX_SNAPSHOT_BYTES` to `MAX_BUILD_BYTES`, `SnapshotUploadMetadata` to `BuildUploadMetadata`, `SnapshotChanges` to `BuildChanges`, `BranchSnapshotChanges` to `BranchBuildChanges`, and `PublishedSnapshot` to `PublishedBuild`.
  - The `KUBB_SNAPSHOT_FAILED` diagnostic is now `KUBB_STUDIO_BUILD_FAILED`, and `Diagnostics.code.snapshotFailed` is now `Diagnostics.code.studioBuildFailed`.
  - To upgrade, use a Kubb Studio that serves `/v1/builds`, and replace `kubb studio snapshot` with `kubb studio build` in CI. Kubb Studio answers the old routes with 410 Gone. ([#4952](https://github.com/kubb-labs/kubb/pull/4952), [`f13faa1`](https://github.com/kubb-labs/kubb/commit/f13faa1032f48d479827e4a8c4880a8e790adca6))
- `kubb studio build` no longer needs tsdown in the project or on `PATH`. It packs the build with `@kubb/build`, which brings its own tsdown.
  
  `@kubb/build` is an optional peer of the CLI. Add it to a project that publishes builds, at the same version as `kubb`:
  
  ```shell
  npm i -D @kubb/build
  ```
  
  Without it, `kubb studio build` stops with an error that names the install command.
  
  You can remove `tsdown` from a project that only installed it for `kubb studio build`. ([#4955](https://github.com/kubb-labs/kubb/pull/4955), [`cf98823`](https://github.com/kubb-labs/kubb/commit/cf9882307c7367dd0349e00eeecedbde716773a6))
- Kubb Studio can ask a connected runner to build a package.
  
  - The runner protocol gains `build`. Studio sends a short-lived ID token for the run, like GitHub Actions OIDC. The runner exchanges it at `/v1/ci/token` for a CI key that works for that run only, then publishes with `createBuild(options).publish()` from `@kubb/build`.
  - A build needs `--allow-write`. Without `--allow-exec`, the runner skips the formatter, the linter, and `output.postGenerate`.
  - `kubb studio start` loads `@kubb/build` from the project, so a project that builds from Studio adds it as a devDependency. Without it, the build fails with `Missing dependency: @kubb/build` and the `npm i -D @kubb/build` command to fix it. The Docker runner refuses the build with `Missing dependency: @kubb/build` when its image has none. ([#4957](https://github.com/kubb-labs/kubb/pull/4957), [`8d17f42`](https://github.com/kubb-labs/kubb/commit/8d17f4229adf468c62544db7950e5324c50e1bf2))

### @kubb/core

#### Features

- Kubb Studio calls snapshots builds now. `kubb studio snapshot` is now `kubb studio build`, with the same flags. The old command is removed, with no alias.
  
  ```diff
  - npx kubb studio snapshot --json
  + npx kubb studio build --json
  ```
  
  - The `--json` output names the package URL `buildIdUrl` instead of `snapshotIdUrl`. Every other field stays the same.
  - The upload goes to `POST /v1/builds` and polls `GET /v1/builds/{id}`, and reads `{ build }` from the response. The tarball part is named `build.tgz`.
  - `@kubb/studio` drops `createSnapshot` and `createSnapshotPackage`. Use `createBuild` from the new `@kubb/build` package instead.
  - `@kubb/studio/protocol` renames `MAX_SNAPSHOT_BYTES` to `MAX_BUILD_BYTES`, `SnapshotUploadMetadata` to `BuildUploadMetadata`, `SnapshotChanges` to `BuildChanges`, `BranchSnapshotChanges` to `BranchBuildChanges`, and `PublishedSnapshot` to `PublishedBuild`.
  - The `KUBB_SNAPSHOT_FAILED` diagnostic is now `KUBB_STUDIO_BUILD_FAILED`, and `Diagnostics.code.snapshotFailed` is now `Diagnostics.code.studioBuildFailed`.
  - To upgrade, use a Kubb Studio that serves `/v1/builds`, and replace `kubb studio snapshot` with `kubb studio build` in CI. Kubb Studio answers the old routes with 410 Gone. ([#4952](https://github.com/kubb-labs/kubb/pull/4952), [`f13faa1`](https://github.com/kubb-labs/kubb/commit/f13faa1032f48d479827e4a8c4880a8e790adca6))

### @kubb/studio

#### Features

- Kubb Studio calls snapshots builds now. `kubb studio snapshot` is now `kubb studio build`, with the same flags. The old command is removed, with no alias.
  
  ```diff
  - npx kubb studio snapshot --json
  + npx kubb studio build --json
  ```
  
  - The `--json` output names the package URL `buildIdUrl` instead of `snapshotIdUrl`. Every other field stays the same.
  - The upload goes to `POST /v1/builds` and polls `GET /v1/builds/{id}`, and reads `{ build }` from the response. The tarball part is named `build.tgz`.
  - `@kubb/studio` drops `createSnapshot` and `createSnapshotPackage`. Use `createBuild` from the new `@kubb/build` package instead.
  - `@kubb/studio/protocol` renames `MAX_SNAPSHOT_BYTES` to `MAX_BUILD_BYTES`, `SnapshotUploadMetadata` to `BuildUploadMetadata`, `SnapshotChanges` to `BuildChanges`, `BranchSnapshotChanges` to `BranchBuildChanges`, and `PublishedSnapshot` to `PublishedBuild`.
  - The `KUBB_SNAPSHOT_FAILED` diagnostic is now `KUBB_STUDIO_BUILD_FAILED`, and `Diagnostics.code.snapshotFailed` is now `Diagnostics.code.studioBuildFailed`.
  - To upgrade, use a Kubb Studio that serves `/v1/builds`, and replace `kubb studio snapshot` with `kubb studio build` in CI. Kubb Studio answers the old routes with 410 Gone. ([#4952](https://github.com/kubb-labs/kubb/pull/4952), [`f13faa1`](https://github.com/kubb-labs/kubb/commit/f13faa1032f48d479827e4a8c4880a8e790adca6))
- Kubb Studio can ask a connected runner to build a package.
  
  - The runner protocol gains `build`. Studio sends a short-lived ID token for the run, like GitHub Actions OIDC. The runner exchanges it at `/v1/ci/token` for a CI key that works for that run only, then publishes with `createBuild(options).publish()` from `@kubb/build`.
  - A build needs `--allow-write`. Without `--allow-exec`, the runner skips the formatter, the linter, and `output.postGenerate`.
  - `kubb studio start` loads `@kubb/build` from the project, so a project that builds from Studio adds it as a devDependency. Without it, the build fails with `Missing dependency: @kubb/build` and the `npm i -D @kubb/build` command to fix it. The Docker runner refuses the build with `Missing dependency: @kubb/build` when its image has none. ([#4957](https://github.com/kubb-labs/kubb/pull/4957), [`8d17f42`](https://github.com/kubb-labs/kubb/commit/8d17f4229adf468c62544db7950e5324c50e1bf2))
- Breaking: `@kubb/studio` no longer creates CI builds, and no longer exports a function for them. Use `createBuild` from the new `@kubb/build` package. It takes the same options without `packageName`, since Studio names the package after the project:
  
  ```diff
  - import { createSnapshot } from '@kubb/studio'
  + import { createBuild } from '@kubb/build'
  
  - await createSnapshot({ apiKey, configs, id, name, packageName, version })
  + await createBuild({ apiKey, configs, id, name, version }).publish()
  ```
  
  `@kubb/studio` now holds only the Studio connection. `@kubb/studio/protocol` still exports the build upload types `BuildUploadMetadata`, `BuildChanges`, `BranchBuildChanges`, and `PublishedBuild`, and `MAX_BUILD_BYTES`. The upload format is unchanged. ([#4955](https://github.com/kubb-labs/kubb/pull/4955), [`cf98823`](https://github.com/kubb-labs/kubb/commit/cf9882307c7367dd0349e00eeecedbde716773a6))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.37.0 — Dec 8, 2026

### @kubb/cli

#### Features

- Name line counts `additions` and `deletions` in the `json` report and the `@kubb/core` reporter types. ([#4948](https://github.com/kubb-labs/kubb/pull/4948), [`31a3b31`](https://github.com/kubb-labs/kubb/commit/31a3b31b241a50f5ccfc4a69299548961a6e8833))
  
  - Rename `ChangedFile` to `FileChange`, and export its status union as `FileStatus`.
  - Rename the counts in `files`, `check.files`, and `fileChanges` of `kubb generate --reporter json`.
  
  ```diff
  - { "path": "src/gen/pet.ts", "status": "modified", "linesAdded": 2, "linesRemoved": 1 }
  + { "path": "src/gen/pet.ts", "status": "modified", "additions": 2, "deletions": 1 }
  ```
- Remove `--diff` from `kubb generate`, so `--check` only lists the out-of-date files with their line counts. ([#4948](https://github.com/kubb-labs/kubb/pull/4948), [`31a3b31`](https://github.com/kubb-labs/kubb/commit/31a3b31b241a50f5ccfc4a69299548961a6e8833))
  
  - Drop `patch` from the `check.files` a custom reporter receives.
  - To see the changed lines, run `kubb generate` and then `git diff`.
  
  ```diff
  - npx kubb generate --check --diff
  + npx kubb generate --check
  ```
- Use the `FileChange` names from `@kubb/core` in the Kubb Studio protocol and in `kubb studio snapshot --json`. ([#4948](https://github.com/kubb-labs/kubb/pull/4948), [`31a3b31`](https://github.com/kubb-labs/kubb/commit/31a3b31b241a50f5ccfc4a69299548961a6e8833))
  
  - Type a dry run's `changes` as `FileChange`, with `additions` and `deletions`. `DryRunChange` is removed.
  - Rename the snapshot lists `changed` and `removed` to `modified` and `deleted`. Update Kubb Studio together with this release.
  
  ```diff
  - { "added": [], "changed": ["src/gen/pet.ts"], "removed": [] }
  + { "added": [], "modified": ["src/gen/pet.ts"], "deleted": [] }
  ```

### @kubb/core

#### Features

- Export `formatFileRow`, which prints one changed file the way the plain summary does. ([#4948](https://github.com/kubb-labs/kubb/pull/4948), [`31a3b31`](https://github.com/kubb-labs/kubb/commit/31a3b31b241a50f5ccfc4a69299548961a6e8833))
  
  ```ts
  formatFileRow({ path: 'src/gen/pet.ts', status: 'modified', additions: 2, deletions: 1 })
  // 'modified  src/gen/pet.ts  +2 -1'
  ```
- Name line counts `additions` and `deletions` in the `json` report and the `@kubb/core` reporter types. ([#4948](https://github.com/kubb-labs/kubb/pull/4948), [`31a3b31`](https://github.com/kubb-labs/kubb/commit/31a3b31b241a50f5ccfc4a69299548961a6e8833))
  
  - Rename `ChangedFile` to `FileChange`, and export its status union as `FileStatus`.
  - Rename the counts in `files`, `check.files`, and `fileChanges` of `kubb generate --reporter json`.
  
  ```diff
  - { "path": "src/gen/pet.ts", "status": "modified", "linesAdded": 2, "linesRemoved": 1 }
  + { "path": "src/gen/pet.ts", "status": "modified", "additions": 2, "deletions": 1 }
  ```
- Remove `--diff` from `kubb generate`, so `--check` only lists the out-of-date files with their line counts. ([#4948](https://github.com/kubb-labs/kubb/pull/4948), [`31a3b31`](https://github.com/kubb-labs/kubb/commit/31a3b31b241a50f5ccfc4a69299548961a6e8833))
  
  - Drop `patch` from the `check.files` a custom reporter receives.
  - To see the changed lines, run `kubb generate` and then `git diff`.
  
  ```diff
  - npx kubb generate --check --diff
  + npx kubb generate --check
  ```

### @kubb/studio

#### Features

- Use the `FileChange` names from `@kubb/core` in the Kubb Studio protocol and in `kubb studio snapshot --json`. ([#4948](https://github.com/kubb-labs/kubb/pull/4948), [`31a3b31`](https://github.com/kubb-labs/kubb/commit/31a3b31b241a50f5ccfc4a69299548961a6e8833))
  
  - Type a dry run's `changes` as `FileChange`, with `additions` and `deletions`. `DryRunChange` is removed.
  - Rename the snapshot lists `changed` and `removed` to `modified` and `deleted`. Update Kubb Studio together with this release.
  
  ```diff
  - { "added": [], "changed": ["src/gen/pet.ts"], "removed": [] }
  + { "added": [], "modified": ["src/gen/pet.ts"], "deleted": [] }
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.36.2 — Dec 8, 2026

### @kubb/studio

#### Bug Fixes

- `readDocument` refuses a document over 24 MB with `The API document is too large to send`. Kubb Studio takes 32 MB per message, and a larger reply failed the runner's connection. ([#4946](https://github.com/kubb-labs/kubb/pull/4946), [`0ec0d83`](https://github.com/kubb-labs/kubb/commit/0ec0d83924e56051e169fd942a9898270042345e))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.36.1 — Dec 8, 2026

### @kubb/core

#### Bug Fixes

- Add `readDocument` to the Kubb Studio runner. It returns the OpenAPI document a kept run generated from, whatever the input was: a file, a URL, a git file, or content Studio sent. Kubb Studio renders it as API docs. A runner keeps the document only with `--allow-read-input`, and refuses the call without it. `BuildOutput` and the result of `generate` gain `document`, the source document the adapter parsed. ([#4944](https://github.com/kubb-labs/kubb/pull/4944), [`3bac02e`](https://github.com/kubb-labs/kubb/commit/3bac02ea299f5688261be5507a313bf172198c13))

### @kubb/studio

#### Bug Fixes

- Add `readDocument` to the Kubb Studio runner. It returns the OpenAPI document a kept run generated from, whatever the input was: a file, a URL, a git file, or content Studio sent. Kubb Studio renders it as API docs. A runner keeps the document only with `--allow-read-input`, and refuses the call without it. `BuildOutput` and the result of `generate` gain `document`, the source document the adapter parsed. ([#4944](https://github.com/kubb-labs/kubb/pull/4944), [`3bac02e`](https://github.com/kubb-labs/kubb/commit/3bac02ea299f5688261be5507a313bf172198c13))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.36.0 — Dec 8, 2026

### @kubb/cli

#### Features

- Rename three `kubb studio` permission flags so they match what they allow:
  
  - `--allow-install` is now `--allow-add`, since it lets Studio run `kubb add`.
  - `--allow-save-input` is now `--allow-input-edit`, since it lets Studio save the `input` spec it sends.
  - `--allow-read-ast` is now `--allow-read-input`, since it lets Studio read the parsed `input` spec.
  
  The old flags still work, but they no longer show in the help and print a deprecation warning. Saved project permissions keep working.
  
  The permission keys in `@kubb/studio/protocol` follow the new names: `allowInstall` is now `allowAdd`, `allowSaveInput` is now `allowInputEdit`, and `allowReadAst` is now `allowReadInput`. The `RunnerPermission` constants and refusal messages are renamed to match: `ADD`, `INPUT_EDIT`, `READ_INPUT`, `ADD_NOT_ALLOWED`, `INPUT_EDIT_NOT_ALLOWED`, and `READ_INPUT_NOT_ALLOWED`. Kubb Studio reads the new keys, so update the runner and Studio together.
  
  `--allow-add`, `--allow-remove`, and `--allow-input-edit` no longer need `--allow-config-edit`. Each one now covers the `kubb.config.ts` change its own action makes. `--allow-config-edit` covers every other config edit from the Studio editor, such as plugin options or adding a plugin to the list. ([#4943](https://github.com/kubb-labs/kubb/pull/4943), [`a3d602c`](https://github.com/kubb-labs/kubb/commit/a3d602c3adf8c409fbc6882e03c737fd37c39485))
- Add `kubb studio push [spec] --runner <runner>`. It sends an OpenAPI document to a connected Kubb Studio runner, which saves it as its input and generates. `--runner` takes the runner ID or slug. Without a spec path, the command sends the `input` of `kubb.config.ts`. It needs an organization `api` key with `runner:push` in `KUBB_TOKEN`, and a runner started with `--allow-input-edit`. `@kubb/studio` exports `pushInput` for the same call. ([#4940](https://github.com/kubb-labs/kubb/pull/4940), [`716c9dc`](https://github.com/kubb-labs/kubb/commit/716c9dcfd7ca8b2252dcbcb347827622aa515f1e))

### @kubb/studio

#### Features

- Rename three `kubb studio` permission flags so they match what they allow:
  
  - `--allow-install` is now `--allow-add`, since it lets Studio run `kubb add`.
  - `--allow-save-input` is now `--allow-input-edit`, since it lets Studio save the `input` spec it sends.
  - `--allow-read-ast` is now `--allow-read-input`, since it lets Studio read the parsed `input` spec.
  
  The old flags still work, but they no longer show in the help and print a deprecation warning. Saved project permissions keep working.
  
  The permission keys in `@kubb/studio/protocol` follow the new names: `allowInstall` is now `allowAdd`, `allowSaveInput` is now `allowInputEdit`, and `allowReadAst` is now `allowReadInput`. The `RunnerPermission` constants and refusal messages are renamed to match: `ADD`, `INPUT_EDIT`, `READ_INPUT`, `ADD_NOT_ALLOWED`, `INPUT_EDIT_NOT_ALLOWED`, and `READ_INPUT_NOT_ALLOWED`. Kubb Studio reads the new keys, so update the runner and Studio together.
  
  `--allow-add`, `--allow-remove`, and `--allow-input-edit` no longer need `--allow-config-edit`. Each one now covers the `kubb.config.ts` change its own action makes. `--allow-config-edit` covers every other config edit from the Studio editor, such as plugin options or adding a plugin to the list. ([#4943](https://github.com/kubb-labs/kubb/pull/4943), [`a3d602c`](https://github.com/kubb-labs/kubb/commit/a3d602c3adf8c409fbc6882e03c737fd37c39485))
- Add `kubb studio push [spec] --runner <runner>`. It sends an OpenAPI document to a connected Kubb Studio runner, which saves it as its input and generates. `--runner` takes the runner ID or slug. Without a spec path, the command sends the `input` of `kubb.config.ts`. It needs an organization `api` key with `runner:push` in `KUBB_TOKEN`, and a runner started with `--allow-input-edit`. `@kubb/studio` exports `pushInput` for the same call. ([#4940](https://github.com/kubb-labs/kubb/pull/4940), [`716c9dc`](https://github.com/kubb-labs/kubb/commit/716c9dcfd7ca8b2252dcbcb347827622aa515f1e))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.35.0 — Dec 8, 2026

### @kubb/cli

#### Features

- Replace `kubb studio status` with `kubb studio list`, which shows every project on this machine that is paired with Kubb Studio, in a table like `kubb list`.
  
  ```diff
  - kubb studio status
  + kubb studio list
  ```
  
  ```text
  PROJECT          RUNNER    ORG   STUDIO                   WORKER     PID    UPTIME
  ~/code/petstore  runner-1  acme  https://studio.kubb.dev  connected  48213  2h 14m
  ```
  
  Run it from any folder. To change permissions, run `kubb studio permissions`. `kubb studio start` prints the worker log path. ([#4930](https://github.com/kubb-labs/kubb/pull/4930), [`255f014`](https://github.com/kubb-labs/kubb/commit/255f014aaaabce4fcad6d3a035c2cec8c14236fb))

### @kubb/core

#### Bug Fixes

- Replace `kubb studio status` with `kubb studio list`, which shows every project on this machine that is paired with Kubb Studio, in a table like `kubb list`.
  
  ```diff
  - kubb studio status
  + kubb studio list
  ```
  
  ```text
  PROJECT          RUNNER    ORG   STUDIO                   WORKER     PID    UPTIME
  ~/code/petstore  runner-1  acme  https://studio.kubb.dev  connected  48213  2h 14m
  ```
  
  Run it from any folder. To change permissions, run `kubb studio permissions`. `kubb studio start` prints the worker log path. ([#4930](https://github.com/kubb-labs/kubb/pull/4930), [`255f014`](https://github.com/kubb-labs/kubb/commit/255f014aaaabce4fcad6d3a035c2cec8c14236fb))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.34.2 — Dec 7, 2026

### @kubb/cli

#### Bug Fixes

- `kubb add` and `kubb remove` list the official extensions under an `Official` title, then the community extensions under a `Community` title. While you search, a title shows only when one of its extensions matches. ([#4927](https://github.com/kubb-labs/kubb/pull/4927), [`830c4e5`](https://github.com/kubb-labs/kubb/commit/830c4e5f4cfd5a840215b1991286f0ee008a6a7e))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.34.1 — Dec 7, 2026

### @kubb/cli

#### Bug Fixes

- Add `kubb self-update`, which updates the Kubb CLI with the package manager that installed it.
  
  ```shell
  kubb self-update
  kubb self-update --dry-run
  ```
  
  - A global install runs `npm i -g`, `pnpm add -g`, `yarn global add`, or `bun add -g`. A project dependency is updated with the project's package manager.
  - Commands other than `generate` and `self-update`, plus `kubb --version` and `kubb --help`, print `Update available: v5.14.2 → v5.34.0. Run kubb self-update to update.` to stderr when npm has a newer version. `kubb generate` keeps its own notice, which now points to `kubb self-update` too. The check runs at most once a day and is skipped in CI. The notice also stays off for AI coding agents, when stderr is not a terminal, and with `--json`. ([#4924](https://github.com/kubb-labs/kubb/pull/4924), [`323b46f`](https://github.com/kubb-labs/kubb/commit/323b46f1d06f024d5f5a6b27c1ab57159d485e2b))

### @kubb/core

#### Bug Fixes

- Add `kubb self-update`, which updates the Kubb CLI with the package manager that installed it.
  
  ```shell
  kubb self-update
  kubb self-update --dry-run
  ```
  
  - A global install runs `npm i -g`, `pnpm add -g`, `yarn global add`, or `bun add -g`. A project dependency is updated with the project's package manager.
  - Commands other than `generate` and `self-update`, plus `kubb --version` and `kubb --help`, print `Update available: v5.14.2 → v5.34.0. Run kubb self-update to update.` to stderr when npm has a newer version. `kubb generate` keeps its own notice, which now points to `kubb self-update` too. The check runs at most once a day and is skipped in CI. The notice also stays off for AI coding agents, when stderr is not a terminal, and with `--json`. ([#4924](https://github.com/kubb-labs/kubb/pull/4924), [`323b46f`](https://github.com/kubb-labs/kubb/commit/323b46f1d06f024d5f5a6b27c1ab57159d485e2b))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.34.0 — Dec 7, 2026

### @kubb/cli

#### Features

- Remove the old camelCase flag spellings, which only printed a deprecation warning. ([#4921](https://github.com/kubb-labs/kubb/pull/4921), [`93a09f0`](https://github.com/kubb-labs/kubb/commit/93a09f081c7c5fa6be26528cab0b7c0b9b81f670))
  
  ```diff
  - kubb studio run --allowWrite --logLevel verbose
  + kubb studio run --allow-write --log-level verbose
  - kubb update --check
  + kubb update --dry-run
  ```
- `kubb search <query>` finds plugins, adapters, and parsers in the Kubb registry. Each word must appear in the id, package, name, or description. ([#4912](https://github.com/kubb-labs/kubb/pull/4912), [`fc94bc0`](https://github.com/kubb-labs/kubb/commit/fc94bc0808402945d2102ce7889d82a1dd8f99ca))
  
  ```shell
  kubb search zod
  kubb search react query
  ```
- Kubb Studio now calls an agent a runner, so `@kubb/studio`, `kubb studio`, and the docs use runner too.
  
  ```diff
  - connectAgent, serveAgent, pairAgent, renewAgentToken, generateAgentKey
  + connectRunner, serveRunner, pairRunner, renewRunnerToken, generateRunnerKey
  - InvalidAgentTokenError, IncompatibleAgentError, AgentPermission, AgentConnectInfo, AgentApi
  + InvalidRunnerTokenError, IncompatibleRunnerError, RunnerPermission, RunnerConnectInfo, RunnerApi
  - KUBB_AGENT_MAX_GENERATIONS, KUBB_AGENT_MAX_GENERATIONS_MB
  + KUBB_RUNNER_MAX_GENERATIONS, KUBB_RUNNER_MAX_GENERATIONS_MB
  ```
  
  - Every other `Agent*` export of `@kubb/studio` and `@kubb/studio/protocol` is now `Runner*`, such as `RunnerMessage`, `RunnerCloseCode`, and `RUNNER_INSTANCE_HEADER`.
  - The client reads and sends `runner` where it used `agent`: the pairing response, the connect info, the reported versions, and the snapshot response. The `studio:connected` hook reports `versions.runner`.
  - `kubb studio snapshot --json` prints `runnerUrl` instead of `agentUrl`.
  - The MCP tools are `kubb_pair_runner`, `kubb_list_runners`, `kubb_start_runner`, and `kubb_stop_runner`.
  - To upgrade, use a Kubb Studio that speaks the runner protocol, rename the environment variables, and run `kubb studio pair` again in each project. ([#4918](https://github.com/kubb-labs/kubb/pull/4918), [`b09dcc6`](https://github.com/kubb-labs/kubb/commit/b09dcc6fdb4949e4205adca03313eef83a2a8604))
- `kubb studio login` is now `kubb studio pair`, and `kubb studio logout` is now `kubb studio unpair`, so the CLI uses the same word as the `kubb_pair_runner` MCP tool and the Studio approval page.
  
  ```diff
  - kubb studio login
  + kubb studio pair
  - kubb studio logout
  + kubb studio unpair
  ```
  
  - `login` and `logout` are removed, so update scripts that call them. ([#4912](https://github.com/kubb-labs/kubb/pull/4912), [`fc94bc0`](https://github.com/kubb-labs/kubb/commit/fc94bc0808402945d2102ce7889d82a1dd8f99ca))
- Remove the deprecated `--token` flag from `kubb studio snapshot`, which now reads the CI API key from `KUBB_TOKEN` only. ([#4921](https://github.com/kubb-labs/kubb/pull/4921), [`93a09f0`](https://github.com/kubb-labs/kubb/commit/93a09f081c7c5fa6be26528cab0b7c0b9b81f670))
  
  ```diff
  - kubb studio snapshot --token $KEY
  + KUBB_TOKEN=$KEY kubb studio snapshot
  ```
- `kubb studio start` and `kubb studio run` connect like `docker start` and `docker run`, pairing first when needed, and Studio can stop a runner.
  
  ```diff
  - kubb studio connect
  + kubb studio run           # in this terminal; --detach for the background
  + kubb studio start         # in the background; --attach for this terminal
  ```
  
  - `kubb studio start` prints the runner ID, so an MCP client can run it and pass the ID to `kubb_generate`.
  - A runner that Studio stops exits and keeps its pairing. `RunnerCloseCode.STOPPED` (4004) tells it so.
  - `kubb studio connect` is removed, and `kubb studio` alone runs `run`. ([#4912](https://github.com/kubb-labs/kubb/pull/4912), [`fc94bc0`](https://github.com/kubb-labs/kubb/commit/fc94bc0808402945d2102ce7889d82a1dd8f99ca))

### @kubb/core

#### Features

- `kubb studio login` is now `kubb studio pair`, and `kubb studio logout` is now `kubb studio unpair`, so the CLI uses the same word as the `kubb_pair_runner` MCP tool and the Studio approval page.
  
  ```diff
  - kubb studio login
  + kubb studio pair
  - kubb studio logout
  + kubb studio unpair
  ```
  
  - `login` and `logout` are removed, so update scripts that call them. ([#4912](https://github.com/kubb-labs/kubb/pull/4912), [`fc94bc0`](https://github.com/kubb-labs/kubb/commit/fc94bc0808402945d2102ce7889d82a1dd8f99ca))

#### Bug Fixes

- Kubb Studio now calls an agent a runner, so `@kubb/studio`, `kubb studio`, and the docs use runner too.
  
  ```diff
  - connectAgent, serveAgent, pairAgent, renewAgentToken, generateAgentKey
  + connectRunner, serveRunner, pairRunner, renewRunnerToken, generateRunnerKey
  - InvalidAgentTokenError, IncompatibleAgentError, AgentPermission, AgentConnectInfo, AgentApi
  + InvalidRunnerTokenError, IncompatibleRunnerError, RunnerPermission, RunnerConnectInfo, RunnerApi
  - KUBB_AGENT_MAX_GENERATIONS, KUBB_AGENT_MAX_GENERATIONS_MB
  + KUBB_RUNNER_MAX_GENERATIONS, KUBB_RUNNER_MAX_GENERATIONS_MB
  ```
  
  - Every other `Agent*` export of `@kubb/studio` and `@kubb/studio/protocol` is now `Runner*`, such as `RunnerMessage`, `RunnerCloseCode`, and `RUNNER_INSTANCE_HEADER`.
  - The client reads and sends `runner` where it used `agent`: the pairing response, the connect info, the reported versions, and the snapshot response. The `studio:connected` hook reports `versions.runner`.
  - `kubb studio snapshot --json` prints `runnerUrl` instead of `agentUrl`.
  - The MCP tools are `kubb_pair_runner`, `kubb_list_runners`, `kubb_start_runner`, and `kubb_stop_runner`.
  - To upgrade, use a Kubb Studio that speaks the runner protocol, rename the environment variables, and run `kubb studio pair` again in each project. ([#4918](https://github.com/kubb-labs/kubb/pull/4918), [`b09dcc6`](https://github.com/kubb-labs/kubb/commit/b09dcc6fdb4949e4205adca03313eef83a2a8604))

### @kubb/studio

#### Features

- Kubb Studio now calls an agent a runner, so `@kubb/studio`, `kubb studio`, and the docs use runner too.
  
  ```diff
  - connectAgent, serveAgent, pairAgent, renewAgentToken, generateAgentKey
  + connectRunner, serveRunner, pairRunner, renewRunnerToken, generateRunnerKey
  - InvalidAgentTokenError, IncompatibleAgentError, AgentPermission, AgentConnectInfo, AgentApi
  + InvalidRunnerTokenError, IncompatibleRunnerError, RunnerPermission, RunnerConnectInfo, RunnerApi
  - KUBB_AGENT_MAX_GENERATIONS, KUBB_AGENT_MAX_GENERATIONS_MB
  + KUBB_RUNNER_MAX_GENERATIONS, KUBB_RUNNER_MAX_GENERATIONS_MB
  ```
  
  - Every other `Agent*` export of `@kubb/studio` and `@kubb/studio/protocol` is now `Runner*`, such as `RunnerMessage`, `RunnerCloseCode`, and `RUNNER_INSTANCE_HEADER`.
  - The client reads and sends `runner` where it used `agent`: the pairing response, the connect info, the reported versions, and the snapshot response. The `studio:connected` hook reports `versions.runner`.
  - `kubb studio snapshot --json` prints `runnerUrl` instead of `agentUrl`.
  - The MCP tools are `kubb_pair_runner`, `kubb_list_runners`, `kubb_start_runner`, and `kubb_stop_runner`.
  - To upgrade, use a Kubb Studio that speaks the runner protocol, rename the environment variables, and run `kubb studio pair` again in each project. ([#4918](https://github.com/kubb-labs/kubb/pull/4918), [`b09dcc6`](https://github.com/kubb-labs/kubb/commit/b09dcc6fdb4949e4205adca03313eef83a2a8604))
- Pair, connect and renew tokens only on Kubb Studio's current API, so the client never calls a deprecated path.
  
  ```diff
  - POST /api/auth/device/code, POST /api/agent/token, POST /api/agent/token/refresh, GET /api/agent/socket
  + POST /api/device/code,      POST /api/device/token (grant_type=refresh_token for renewals), GET /api/me/socket
  ```
  
  - Replaces `AGENT_SOCKET_PATH` with `SOCKET_PATH` and drops `PairingSession.tokenPath`.
  - To upgrade, use a Kubb Studio that serves these paths. kubb.studio keeps the old ones for older clients. ([#4917](https://github.com/kubb-labs/kubb/pull/4917), [`6750c41`](https://github.com/kubb-labs/kubb/commit/6750c41d9852538947ce2ea5650d230f8893fe05))
- `kubb studio login` is now `kubb studio pair`, and `kubb studio logout` is now `kubb studio unpair`, so the CLI uses the same word as the `kubb_pair_runner` MCP tool and the Studio approval page.
  
  ```diff
  - kubb studio login
  + kubb studio pair
  - kubb studio logout
  + kubb studio unpair
  ```
  
  - `login` and `logout` are removed, so update scripts that call them. ([#4912](https://github.com/kubb-labs/kubb/pull/4912), [`fc94bc0`](https://github.com/kubb-labs/kubb/commit/fc94bc0808402945d2102ce7889d82a1dd8f99ca))
- `kubb studio start` and `kubb studio run` connect like `docker start` and `docker run`, pairing first when needed, and Studio can stop a runner.
  
  ```diff
  - kubb studio connect
  + kubb studio run           # in this terminal; --detach for the background
  + kubb studio start         # in the background; --attach for this terminal
  ```
  
  - `kubb studio start` prints the runner ID, so an MCP client can run it and pass the ID to `kubb_generate`.
  - A runner that Studio stops exits and keeps its pairing. `RunnerCloseCode.STOPPED` (4004) tells it so.
  - `kubb studio connect` is removed, and `kubb studio` alone runs `run`. ([#4912](https://github.com/kubb-labs/kubb/pull/4912), [`fc94bc0`](https://github.com/kubb-labs/kubb/commit/fc94bc0808402945d2102ce7889d82a1dd8f99ca))

#### Bug Fixes

- Pair through Kubb Studio's `/api/device` routes, and fall back to the old paths on a Studio that does not have them yet. ([#4913](https://github.com/kubb-labs/kubb/pull/4913), [`99756b3`](https://github.com/kubb-labs/kubb/commit/99756b3125535aca978a83f08290f1a9e6d49382))
  
  ```diff
  - POST /api/auth/device/code, POST /api/agent/token
  + POST /api/device/code,      POST /api/device/token
  ```

### unplugin-kubb

#### Bug Fixes

- An import of a config's `input` file now loads as a spec module when the project path goes through a symlink, such as macOS's `/var` to `/private/var`. Vite, Rolldown, esbuild, and Rspack hand the plugin the real path, so the file used to load as plain JSON. ([#4916](https://github.com/kubb-labs/kubb/pull/4916), [`1a460a2`](https://github.com/kubb-labs/kubb/commit/1a460a24177664ae4b88dabc9095eccda050f8dd))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.33.1 — Dec 5, 2026

### @kubb/cli

#### Bug Fixes

- `kubb add` and `kubb remove` take several ids, and without ids they let you pick several extensions from a searchable list.
  
  - Each id runs in turn with its own preview, confirmation, and summary. `kubb add` adds a plugin before the plugins that need it, and `kubb remove` removes it after them.
  - Answering no skips one id, and Ctrl+C or Esc stops the run. `kubb add` does not ask again about a plugin you declined, and `kubb remove` skips the plugins a kept plugin needs without an error. When an id fails, the exit code stays non-zero and the next ids still run.
  - `kubb add` lists only the extensions the project has not installed, and none that ship with `kubb`. `kubb remove` lists the installed ones, except adapters and the extensions that ship with `kubb`.
  - Without ids, `--yes` or a run outside a terminal, such as in CI, exits with code 2.
  - The pickers of `kubb add`, `kubb remove`, and `kubb update` sort the extensions by id and show rows such as `plugin-zod · Zod schemas from your spec` or `plugin-ts · 1.2.0 → 2.0.0 · major`. ([#4909](https://github.com/kubb-labs/kubb/pull/4909), [`d5b0f64`](https://github.com/kubb-labs/kubb/commit/d5b0f647ba9e2bbccb62eff830f430ab0275706c))

### kubb

#### Bug Fixes

- `kubb add` and `kubb remove` take several ids, and without ids they let you pick several extensions from a searchable list.
  
  - Each id runs in turn with its own preview, confirmation, and summary. `kubb add` adds a plugin before the plugins that need it, and `kubb remove` removes it after them.
  - Answering no skips one id, and Ctrl+C or Esc stops the run. `kubb add` does not ask again about a plugin you declined, and `kubb remove` skips the plugins a kept plugin needs without an error. When an id fails, the exit code stays non-zero and the next ids still run.
  - `kubb add` lists only the extensions the project has not installed, and none that ship with `kubb`. `kubb remove` lists the installed ones, except adapters and the extensions that ship with `kubb`.
  - Without ids, `--yes` or a run outside a terminal, such as in CI, exits with code 2.
  - The pickers of `kubb add`, `kubb remove`, and `kubb update` sort the extensions by id and show rows such as `plugin-zod · Zod schemas from your spec` or `plugin-ts · 1.2.0 → 2.0.0 · major`. ([#4909](https://github.com/kubb-labs/kubb/pull/4909), [`d5b0f64`](https://github.com/kubb-labs/kubb/commit/d5b0f647ba9e2bbccb62eff830f430ab0275706c))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.33.0 — Dec 5, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Speed up generation on large specs. The generated output does not change. ([#4903](https://github.com/kubb-labs/kubb/pull/4903), [`b8a7830`](https://github.com/kubb-labs/kubb/commit/b8a783008d5cce4445a144208ca70ff0624f04c2))
- Shortens the docs pages for the OpenAPI adapter, the Markdown and TypeScript parsers, and the barrel plugin.
  
  - The `@kubb/parser-ts` docs say that it drops the extension from import specifiers only. File names on disk never change. ([#4900](https://github.com/kubb-labs/kubb/pull/4900), [`076f533`](https://github.com/kubb-labs/kubb/commit/076f5332d3f7f350da559903e4bcace8950c7d55))

### @kubb/ast

#### Bug Fixes

- Speed up generation on large specs. The generated output does not change. ([#4903](https://github.com/kubb-labs/kubb/pull/4903), [`b8a7830`](https://github.com/kubb-labs/kubb/commit/b8a783008d5cce4445a144208ca70ff0624f04c2))

### @kubb/cli

#### Features

- `kubb add`, `kubb init`, and `kubb update` install the libraries a plugin's generated code imports, such as `zod`. ([#4902](https://github.com/kubb-labs/kubb/pull/4902), [`8c2d7ef`](https://github.com/kubb-labs/kubb/commit/8c2d7ef79059cbbd46ed5c82eba7787ef68a78a0))
  
  - `kubb-extension.json` takes an optional `runtimeDependencies`: each npm package the generated code imports, with its semver range.
  - Each command installs the ones the project lacks as `dependencies` after the plugins, and warns when an installed version is outside a range.
  - When that install fails, or with `kubb add --no-install`, the plugins stay configured and Kubb names the libraries to add. Studio still reports the extension as installed or updated.
  
  ```diff
    {
      "name": "plugin-zod",
  +   "runtimeDependencies": { "zod": "^4.0.0" }
    }
  ```

#### Bug Fixes

- Print the plain summary in CI and pipes, and keep spinners, step lines, and the banner for interactive terminals. ([#4904](https://github.com/kubb-labs/kubb/pull/4904), [`40a936e`](https://github.com/kubb-labs/kubb/commit/40a936e1684972e1202603f7120da56eebd38161))
  
  - `kubb generate` and `kubb validate` print the same summary-first text for CI, a pipe, and an AI agent, without the banner, step lines, update notice, or streamed post-generate output. Scripts that read the output, or need every problem, should use `--reporter json`.
  - A config without `cli` in `reporters` prints no summary, also for an AI agent.
  - A `--check` without a readable `kubb-lock.json` now says why formatted files show as out of date, also when files changed.
  
  ```diff
  - Parsing spec
  - ✓ Generated 18 files · 54 unchanged
  + ✓ kubb generate · 18 files changed · +312 -47 · 466ms
  ```
- Exit `kubb studio` with 130 on Ctrl+C and 143 on `SIGTERM`, as `kubb generate --watch` does. Pressing `b` still exits with 0. ([#4905](https://github.com/kubb-labs/kubb/pull/4905), [`943581c`](https://github.com/kubb-labs/kubb/commit/943581c4c0c98149133b73b2ab5e28a2db27bd60))
- Exit with code 2 for a wrong flag, argument, or environment variable, so `kubb generate --check` keeps 1 for out-of-date files. ([#4905](https://github.com/kubb-labs/kubb/pull/4905), [`943581c`](https://github.com/kubb-labs/kubb/commit/943581c4c0c98149133b73b2ab5e28a2db27bd60))
  
  - Covers unknown flags, bad values, a missing or malformed extension id, and `KUBB_INVALID_ARGUMENT` errors in every command.
  
  ```diff
    kubb generate --check --reporter jsn
  - exit 1   # read by CI as "out of date"
  + exit 2
  ```

### @kubb/core

#### Features

- `kubb add`, `kubb init`, and `kubb update` install the libraries a plugin's generated code imports, such as `zod`. ([#4902](https://github.com/kubb-labs/kubb/pull/4902), [`8c2d7ef`](https://github.com/kubb-labs/kubb/commit/8c2d7ef79059cbbd46ed5c82eba7787ef68a78a0))
  
  - `kubb-extension.json` takes an optional `runtimeDependencies`: each npm package the generated code imports, with its semver range.
  - Each command installs the ones the project lacks as `dependencies` after the plugins, and warns when an installed version is outside a range.
  - When that install fails, or with `kubb add --no-install`, the plugins stay configured and Kubb names the libraries to add. Studio still reports the extension as installed or updated.
  
  ```diff
    {
      "name": "plugin-zod",
  +   "runtimeDependencies": { "zod": "^4.0.0" }
    }
  ```

#### Bug Fixes

- Speed up generation on large specs. The generated output does not change. ([#4903](https://github.com/kubb-labs/kubb/pull/4903), [`b8a7830`](https://github.com/kubb-labs/kubb/commit/b8a783008d5cce4445a144208ca70ff0624f04c2))
- Print the plain summary in CI and pipes, and keep spinners, step lines, and the banner for interactive terminals. ([#4904](https://github.com/kubb-labs/kubb/pull/4904), [`40a936e`](https://github.com/kubb-labs/kubb/commit/40a936e1684972e1202603f7120da56eebd38161))
  
  - `kubb generate` and `kubb validate` print the same summary-first text for CI, a pipe, and an AI agent, without the banner, step lines, update notice, or streamed post-generate output. Scripts that read the output, or need every problem, should use `--reporter json`.
  - A config without `cli` in `reporters` prints no summary, also for an AI agent.
  - A `--check` without a readable `kubb-lock.json` now says why formatted files show as out of date, also when files changed.
  
  ```diff
  - Parsing spec
  - ✓ Generated 18 files · 54 unchanged
  + ✓ kubb generate · 18 files changed · +312 -47 · 466ms
  ```

### @kubb/kit

#### Bug Fixes

- Speed up generation on large specs. The generated output does not change. ([#4903](https://github.com/kubb-labs/kubb/pull/4903), [`b8a7830`](https://github.com/kubb-labs/kubb/commit/b8a783008d5cce4445a144208ca70ff0624f04c2))

### @kubb/parser-md

#### Bug Fixes

- Shortens the docs pages for the OpenAPI adapter, the Markdown and TypeScript parsers, and the barrel plugin.
  
  - The `@kubb/parser-ts` docs say that it drops the extension from import specifiers only. File names on disk never change. ([#4900](https://github.com/kubb-labs/kubb/pull/4900), [`076f533`](https://github.com/kubb-labs/kubb/commit/076f5332d3f7f350da559903e4bcace8950c7d55))

### @kubb/parser-ts

#### Bug Fixes

- Shortens the docs pages for the OpenAPI adapter, the Markdown and TypeScript parsers, and the barrel plugin.
  
  - The `@kubb/parser-ts` docs say that it drops the extension from import specifiers only. File names on disk never change. ([#4900](https://github.com/kubb-labs/kubb/pull/4900), [`076f533`](https://github.com/kubb-labs/kubb/commit/076f5332d3f7f350da559903e4bcace8950c7d55))

### @kubb/plugin-barrel

#### Bug Fixes

- Shortens the docs pages for the OpenAPI adapter, the Markdown and TypeScript parsers, and the barrel plugin.
  
  - The `@kubb/parser-ts` docs say that it drops the extension from import specifiers only. File names on disk never change. ([#4900](https://github.com/kubb-labs/kubb/pull/4900), [`076f533`](https://github.com/kubb-labs/kubb/commit/076f5332d3f7f350da559903e4bcace8950c7d55))

### @kubb/studio

#### Features

- `kubb add`, `kubb init`, and `kubb update` install the libraries a plugin's generated code imports, such as `zod`. ([#4902](https://github.com/kubb-labs/kubb/pull/4902), [`8c2d7ef`](https://github.com/kubb-labs/kubb/commit/8c2d7ef79059cbbd46ed5c82eba7787ef68a78a0))
  
  - `kubb-extension.json` takes an optional `runtimeDependencies`: each npm package the generated code imports, with its semver range.
  - Each command installs the ones the project lacks as `dependencies` after the plugins, and warns when an installed version is outside a range.
  - When that install fails, or with `kubb add --no-install`, the plugins stay configured and Kubb names the libraries to add. Studio still reports the extension as installed or updated.
  
  ```diff
    {
      "name": "plugin-zod",
  +   "runtimeDependencies": { "zod": "^4.0.0" }
    }
  ```

### kubb

#### Features

- `kubb add`, `kubb init`, and `kubb update` install the libraries a plugin's generated code imports, such as `zod`. ([#4902](https://github.com/kubb-labs/kubb/pull/4902), [`8c2d7ef`](https://github.com/kubb-labs/kubb/commit/8c2d7ef79059cbbd46ed5c82eba7787ef68a78a0))
  
  - `kubb-extension.json` takes an optional `runtimeDependencies`: each npm package the generated code imports, with its semver range.
  - Each command installs the ones the project lacks as `dependencies` after the plugins, and warns when an installed version is outside a range.
  - When that install fails, or with `kubb add --no-install`, the plugins stay configured and Kubb names the libraries to add. Studio still reports the extension as installed or updated.
  
  ```diff
    {
      "name": "plugin-zod",
  +   "runtimeDependencies": { "zod": "^4.0.0" }
    }
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.32.0 — Dec 5, 2026

### @kubb/adapter-oas

#### Bug Fixes

- `@kubb/adapter-oas` and `@kubb/plugin-barrel` no longer list `@kubb/ast` as a dependency, since neither imports it. They still get it through `@kubb/kit`. ([#4892](https://github.com/kubb-labs/kubb/pull/4892), [`6a31d5f`](https://github.com/kubb-labs/kubb/commit/6a31d5f51dc463fca8d653f0892df166e63559b9))
- Give `KUBB_INVALID_SPEC` the location of the problem in the spec. `kubb validate` now prints its line and column, such as `at: openapi.yaml:8:9`, and the `json` report has a `position`. A missing `$ref` points at the line that uses it. Each `KUBB_INVALID_SPEC` warning from `kubb generate` with `validate: true` gets its location too.
  
  The message now names each problem by its JSON pointer, such as `/paths/~1pets/get/responses/200 must have required property 'description'`, instead of a code frame from a JSON copy of the spec with the wrong line numbers. ([#4896](https://github.com/kubb-labs/kubb/pull/4896), [`52893da`](https://github.com/kubb-labs/kubb/commit/52893da884e413086a4e3ee21c04f75f3dda6c8f))

### @kubb/cli

#### Features

- Print plain text for AI coding agents. When Claude Code, Cursor, Codex, or another agent runs `kubb generate`, the `cli` reporter prints a headline, the changed files, and each problem with its line, cause, fix, and docs link, without a banner or spinners.
  
  ```text
  ✗ kubb generate failed · 1 error · 19ms
  output: ./src/gen
  versions: kubb 5.31.0, @kubb/plugin-ts 5.31.0, @kubb/plugin-zod 5.31.0
  
  error KUBB_REF_NOT_FOUND: Could not find a definition for #/components/schemas/Pet.
    at: openapi.yaml:14:15 (#/components/schemas/Pet)
    why: A `$ref` could not be resolved in the source document.
    fix: Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.
    docs: https://kubb.dev/docs/5.x/reference/diagnostics#kubb-ref-not-found
  
  next: fix the errors above, then run `kubb generate` again
  ```
  
  Pass `--reporter json` for the JSON report instead.
  
  - `kubb validate` takes `--reporter cli|json`, prints the same plain text for an agent, and its errors now show the code, fix, and docs link.
  - Warnings and a failed command's output print after the agent summary. A config that fails before its summary prints `✗ kubb generate failed` first.
  - `createCliReporter` takes `audience: 'agent'` to render this layout.
  - The `json` report lists each changed file in `files`, and each diagnostic in a local spec has a `position` with its file, line, and column.
  - `kubb generate --reporter json` prints a failed report on stdout when the config does not load, instead of leaving stdout empty.
  - The `json` report now also has `fileChanges`, `filesUnchanged`, and `filesFromLockfile` outside `--check`, and `filesCreated` counts added, modified, and unchanged files, as the `cli` summary does.
  - An agent that runs `kubb generate` on an up-to-date project gets the `kubb-lock.json` skip, with one line of output.
  - The agent output lists at most 20 problems, errors first, as Kubb Studio does, and prints a `versions:` line. The `json` report has the same `versions` object: the Kubb version and each installed extension package. ([#4895](https://github.com/kubb-labs/kubb/pull/4895), [`819c55e`](https://github.com/kubb-labs/kubb/commit/819c55ec79cae605aec6924de1a46cb4dfefd6f2))
- Remove the `kubb mcp` command and the `@kubb/mcp` package. An AI coding agent with a shell, such as Claude Code, Cursor, or Codex, runs `kubb generate` and `kubb validate` directly, and Kubb prints the `agent` report for it. Clients without a shell, such as Claude Desktop or Claude on the web, can run Kubb through the [Kubb Studio connector](https://kubb.dev/docs/5.x/ai/studio).
  
  The Kubb Claude Code plugin is removed too, with its `/kubb:` commands, skills, and agent. Claude Code runs the `kubb` CLI directly, and reads the Kubb docs through Context7 or `llms.txt`.
  
  To migrate, uninstall the plugin with `/plugin uninstall kubb`, remove the `kubb` entry from your MCP client config, such as `.mcp.json` or `claude_desktop_config.json`, and uninstall `@kubb/mcp` if you added it yourself. ([#4895](https://github.com/kubb-labs/kubb/pull/4895), [`819c55e`](https://github.com/kubb-labs/kubb/commit/819c55ec79cae605aec6924de1a46cb4dfefd6f2))

#### Bug Fixes

- Skip the telemetry notice when an AI coding agent, such as Claude Code, Cursor, or Codex, runs a command. Agents read stderr too, so the notice was two extra lines on every run. Telemetry stays on, and `KUBB_DISABLE_TELEMETRY=1` still turns it off. ([#4896](https://github.com/kubb-labs/kubb/pull/4896), [`52893da`](https://github.com/kubb-labs/kubb/commit/52893da884e413086a4e3ee21c04f75f3dda6c8f))
- Print the problems of a config that throws before its summary, instead of dropping them when the next config starts. ([#4898](https://github.com/kubb-labs/kubb/pull/4898), [`ee5fdc6`](https://github.com/kubb-labs/kubb/commit/ee5fdc61237283d98fb44a7a91e9b3acfee4bfc4))
- Print a command error once. An unknown flag such as `kubb generate --nope` now prints the flag error and the `--help` hint, without the `AggregateError` stack trace after it. ([#4896](https://github.com/kubb-labs/kubb/pull/4896), [`52893da`](https://github.com/kubb-labs/kubb/commit/52893da884e413086a4e3ee21c04f75f3dda6c8f))

### @kubb/core

#### Features

- Print plain text for AI coding agents. When Claude Code, Cursor, Codex, or another agent runs `kubb generate`, the `cli` reporter prints a headline, the changed files, and each problem with its line, cause, fix, and docs link, without a banner or spinners.
  
  ```text
  ✗ kubb generate failed · 1 error · 19ms
  output: ./src/gen
  versions: kubb 5.31.0, @kubb/plugin-ts 5.31.0, @kubb/plugin-zod 5.31.0
  
  error KUBB_REF_NOT_FOUND: Could not find a definition for #/components/schemas/Pet.
    at: openapi.yaml:14:15 (#/components/schemas/Pet)
    why: A `$ref` could not be resolved in the source document.
    fix: Add the schema under `components.schemas`, or fix the `$ref`. Run `kubb validate` to check the spec.
    docs: https://kubb.dev/docs/5.x/reference/diagnostics#kubb-ref-not-found
  
  next: fix the errors above, then run `kubb generate` again
  ```
  
  Pass `--reporter json` for the JSON report instead.
  
  - `kubb validate` takes `--reporter cli|json`, prints the same plain text for an agent, and its errors now show the code, fix, and docs link.
  - Warnings and a failed command's output print after the agent summary. A config that fails before its summary prints `✗ kubb generate failed` first.
  - `createCliReporter` takes `audience: 'agent'` to render this layout.
  - The `json` report lists each changed file in `files`, and each diagnostic in a local spec has a `position` with its file, line, and column.
  - `kubb generate --reporter json` prints a failed report on stdout when the config does not load, instead of leaving stdout empty.
  - The `json` report now also has `fileChanges`, `filesUnchanged`, and `filesFromLockfile` outside `--check`, and `filesCreated` counts added, modified, and unchanged files, as the `cli` summary does.
  - An agent that runs `kubb generate` on an up-to-date project gets the `kubb-lock.json` skip, with one line of output.
  - The agent output lists at most 20 problems, errors first, as Kubb Studio does, and prints a `versions:` line. The `json` report has the same `versions` object: the Kubb version and each installed extension package. ([#4895](https://github.com/kubb-labs/kubb/pull/4895), [`819c55e`](https://github.com/kubb-labs/kubb/commit/819c55ec79cae605aec6924de1a46cb4dfefd6f2))

#### Bug Fixes

- `fsStorage().readKeys()` now lists hidden files, such as the runtime files a run writes to `src/gen/.kubb`, as `memoryStorage` already did. `output.clean` deletes those files too. Kubb Studio no longer reports the `.kubb` files as changed on every run, and a dry run with `output.clean` now lists them when it would delete them. ([#4893](https://github.com/kubb-labs/kubb/pull/4893), [`8a6b03d`](https://github.com/kubb-labs/kubb/commit/8a6b03d836ffed58fa7483091caee2e931b24066))

### @kubb/kit

#### Bug Fixes

- Installing a plugin next to `kubb` no longer warns about an unmet peer dependency on `@kubb/ast` or `@kubb/core`. `@kubb/kit` and `@kubb/plugin-barrel` now list both as dependencies with a caret range, so the package manager reuses the copy that `kubb` installs. ([#4890](https://github.com/kubb-labs/kubb/pull/4890), [`445f387`](https://github.com/kubb-labs/kubb/commit/445f3875dc9649265b5982a12e949c2b04e9c67d))
- A sticky `RegExp` in `include`, `exclude`, or `override`, such as `/pets/y`, now matches on every call. Before, it matched once and then failed, because it kept its `lastIndex` between calls. ([#4867](https://github.com/kubb-labs/kubb/pull/4867), [`be7537e`](https://github.com/kubb-labs/kubb/commit/be7537e6f5640b83b975b755001bf1a0e1faf6c0))

### @kubb/plugin-barrel

#### Bug Fixes

- `@kubb/adapter-oas` and `@kubb/plugin-barrel` no longer list `@kubb/ast` as a dependency, since neither imports it. They still get it through `@kubb/kit`. ([#4892](https://github.com/kubb-labs/kubb/pull/4892), [`6a31d5f`](https://github.com/kubb-labs/kubb/commit/6a31d5f51dc463fca8d653f0892df166e63559b9))
- Installing a plugin next to `kubb` no longer warns about an unmet peer dependency on `@kubb/ast` or `@kubb/core`. `@kubb/kit` and `@kubb/plugin-barrel` now list both as dependencies with a caret range, so the package manager reuses the copy that `kubb` installs. ([#4890](https://github.com/kubb-labs/kubb/pull/4890), [`445f387`](https://github.com/kubb-labs/kubb/commit/445f3875dc9649265b5982a12e949c2b04e9c67d))

### @kubb/studio

#### Features

- The `kubb:diagnostic` event an agent sends to Kubb Studio now has a `position` with the spec file, line, and column, when the spec is a local file inside the project root. Kubb Studio can then show the same location as `kubb generate --reporter json`. ([#4895](https://github.com/kubb-labs/kubb/pull/4895), [`819c55e`](https://github.com/kubb-labs/kubb/commit/819c55ec79cae605aec6924de1a46cb4dfefd6f2))

#### Bug Fixes

- `fsStorage().readKeys()` now lists hidden files, such as the runtime files a run writes to `src/gen/.kubb`, as `memoryStorage` already did. `output.clean` deletes those files too. Kubb Studio no longer reports the `.kubb` files as changed on every run, and a dry run with `output.clean` now lists them when it would delete them. ([#4893](https://github.com/kubb-labs/kubb/pull/4893), [`8a6b03d`](https://github.com/kubb-labs/kubb/commit/8a6b03d836ffed58fa7483091caee2e931b24066))
- Kubb Studio sets an adapter option, such as `integerType`, in a `kubb.config.ts` that sets no `adapter`: ([#4897](https://github.com/kubb-labs/kubb/pull/4897), [`921f7bf`](https://github.com/kubb-labs/kubb/commit/921f7bfb23606ed028725f8faa7b644749647943))
  
  ```diff
    export default defineConfig({
      input: './petstore.yaml',
  +   adapter: adapterOas({ integerType: 'number' }),
    })
  ```
- `npm i kubb` and `npx kubb init` work again on npm 10, which failed with "Cannot read properties of null (reading 'edgesOut')".
  
  - Drop the optional `tsdown` peer. Snapshots build with the project's `tsdown` or the one on PATH. ([#4897](https://github.com/kubb-labs/kubb/pull/4897), [`921f7bf`](https://github.com/kubb-labs/kubb/commit/921f7bfb23606ed028725f8faa7b644749647943))

### kubb

#### Features

- Remove the `kubb mcp` command and the `@kubb/mcp` package. An AI coding agent with a shell, such as Claude Code, Cursor, or Codex, runs `kubb generate` and `kubb validate` directly, and Kubb prints the `agent` report for it. Clients without a shell, such as Claude Desktop or Claude on the web, can run Kubb through the [Kubb Studio connector](https://kubb.dev/docs/5.x/ai/studio).
  
  The Kubb Claude Code plugin is removed too, with its `/kubb:` commands, skills, and agent. Claude Code runs the `kubb` CLI directly, and reads the Kubb docs through Context7 or `llms.txt`.
  
  To migrate, uninstall the plugin with `/plugin uninstall kubb`, remove the `kubb` entry from your MCP client config, such as `.mcp.json` or `claude_desktop_config.json`, and uninstall `@kubb/mcp` if you added it yourself. ([#4895](https://github.com/kubb-labs/kubb/pull/4895), [`819c55e`](https://github.com/kubb-labs/kubb/commit/819c55ec79cae605aec6924de1a46cb4dfefd6f2))

#### Bug Fixes

- `npm i kubb` and `npx kubb init` work again on npm 10, which failed with "Cannot read properties of null (reading 'edgesOut')".
  
  - Drop the optional `tsdown` peer. Snapshots build with the project's `tsdown` or the one on PATH. ([#4897](https://github.com/kubb-labs/kubb/pull/4897), [`921f7bf`](https://github.com/kubb-labs/kubb/commit/921f7bfb23606ed028725f8faa7b644749647943))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.31.0 — Dec 4, 2026

### @kubb/studio

#### Features

- An agent can now run a generation as a dry run, and every run reports the versions that generated it.
  
  - `GenerateInput.dryRun` generates into memory and writes no generated file to the project, even with `--allow-write`. The result holds `changes`: each file the run would add, modify or delete on disk, with `linesAdded` and `linesRemoved`. A file the formatter rewrote counts as unchanged when `kubb-lock.json` records it, as in `kubb generate --dry-run`. A dry run runs no formatter, linter or `output.postGenerate` command. It needs `--allow-read`, since `changes` describes the generated files on disk. With `output.clean`, every file left in the output folder counts as deleted, `node_modules` included.
  - `GenerateResult.versions` holds the Kubb release of the agent and the version of each installed Kubb extension, such as `@kubb/plugin-ts`.
  - An operation in the code index holds its OpenAPI `tags`.
  
  An agent from before this release ignores `dryRun` and writes the files, so Kubb Studio sends it only to an agent on this release or later. ([#4886](https://github.com/kubb-labs/kubb/pull/4886), [`5d2b732`](https://github.com/kubb-labs/kubb/commit/5d2b73220c56053e51d94df0d96e047d8eca306a))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.30.1 — Dec 3, 2026

### @kubb/cli

#### Bug Fixes

- A command, event, or result of the Studio connection now names another resource as an object. The earlier names are gone, so an agent on this release needs a Kubb Studio that sends the new ones.
  
  - A run is `run.id` in `GenerateInput`, `ReadFilesInput`, `ReadInputInput`, `GenerationEvent`, and `DiskOutput`, where it was `runId`.
  - `AgentConnectInfo` has `agent.slug` and `organization.slug`, where it had `agentSlug` and `organizationSlug`. The `studio:connected` hook gets the new names.
  - `PairingResult` has `organization.slug` next to `agent`, where it had `agent.organizationSlug`.
  - `AgentMessage.STUDIO_OUTDATED` is removed. A request that names no `run.id` is refused with `AgentMessage.RUN_REQUIRED`.
  
  `baseId` in the snapshot metadata and the credentials `kubb studio` stores stay as they are. ([#4882](https://github.com/kubb-labs/kubb/pull/4882), [`22b4b13`](https://github.com/kubb-labs/kubb/commit/22b4b13502ea0506678a0675096f8a959eaff893))

### @kubb/studio

#### Bug Fixes

- A command, event, or result of the Studio connection now names another resource as an object. The earlier names are gone, so an agent on this release needs a Kubb Studio that sends the new ones.
  
  - A run is `run.id` in `GenerateInput`, `ReadFilesInput`, `ReadInputInput`, `GenerationEvent`, and `DiskOutput`, where it was `runId`.
  - `AgentConnectInfo` has `agent.slug` and `organization.slug`, where it had `agentSlug` and `organizationSlug`. The `studio:connected` hook gets the new names.
  - `PairingResult` has `organization.slug` next to `agent`, where it had `agent.organizationSlug`.
  - `AgentMessage.STUDIO_OUTDATED` is removed. A request that names no `run.id` is refused with `AgentMessage.RUN_REQUIRED`.
  
  `baseId` in the snapshot metadata and the credentials `kubb studio` stores stay as they are. ([#4882](https://github.com/kubb-labs/kubb/pull/4882), [`22b4b13`](https://github.com/kubb-labs/kubb/commit/22b4b13502ea0506678a0675096f8a959eaff893))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.30.0 — Dec 3, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Keep `not`, `contains` and `if`/`then`/`else` checks working with `emptySchemaType: 'void'` or `unknownType: 'void'`. ([#4878](https://github.com/kubb-labs/kubb/pull/4878), [`3b74a73`](https://github.com/kubb-labs/kubb/commit/3b74a73bbee9d1cc05d1fe9d7f0866e6f8827d3a))
  
  - Reads a subschema without a type inside `not`, `if`, `then`, `else`, `dependentSchemas` and `contains` as `unknown`, also behind a `$ref`.
  - Keeps a boolean branch such as `then: false`, and `not: true`, which were dropped.
  - Reads `minItems`, `maxItems`, `uniqueItems` and `contains` without a `type` as an array check inside a branch.
  
  ```diff
  - z.void().refine((value) => !z.object({ deletedAt: z.void() }).safeParse(value).success)
  + z.unknown().refine((value) => !z.object({ deletedAt: z.unknown() }).safeParse(value).success)
  ```
- Update `@scalar/openapi-upgrader` to 0.5.4 and `package-manager-detector` to 1.10.0. ([#4880](https://github.com/kubb-labs/kubb/pull/4880), [`fbf24ab`](https://github.com/kubb-labs/kubb/commit/fbf24abce17e879ecf37b418be6bb2aa6113d167))
- Keep `if`/`then`/`else`, `dependentRequired` and `dependentSchemas` of an inline `allOf` member in the schema a `$ref` resolves to. ([#4879](https://github.com/kubb-labs/kubb/pull/4879), [`5b11806`](https://github.com/kubb-labs/kubb/commit/5b11806307cde4d3bb07c1c87ad4842f6eaaf093))
  
  - Keeps `additionalProperties`, `patternProperties`, `propertyNames`, `minProperties`, `maxProperties` and `nullable` of such a member too.
  - Reads `if`/`then`/`else` next to `allOf` and `properties` once, where the same check ran twice.
  
  ```diff
  - export const petSchema = z.discriminatedUnion('kind', [
  -   catSchema.extend({ kind: z.enum(['cat']) }),
  + export const petSchema = z.union([
  +   catSchema.and(z.object({ kind: z.enum(['cat']) })),
  ```

### @kubb/cli

#### Features

- `kubb studio snapshot` sends the repository and the pull request of a GitHub Actions run as `repository` and `pullRequestNumber` in the upload metadata. It also sends `Prefer: respond-async`. When Kubb Studio answers `202`, it polls `GET /v1/snapshots/{id}` until the snapshot is stored, and fails when storing failed or after 5 minutes. ([#4873](https://github.com/kubb-labs/kubb/pull/4873), [`e46f4af`](https://github.com/kubb-labs/kubb/commit/e46f4af8c43db21e572bc7ccdb0e32af6d41601a))

#### Bug Fixes

- Update `@scalar/openapi-upgrader` to 0.5.4 and `package-manager-detector` to 1.10.0. ([#4880](https://github.com/kubb-labs/kubb/pull/4880), [`fbf24ab`](https://github.com/kubb-labs/kubb/commit/fbf24abce17e879ecf37b418be6bb2aa6113d167))
- Breaking for the Studio connection: `jobId` is now `runId` in every command, event and result of `@kubb/studio`, and `AgentMessage.JOB_REQUIRED` is now `AgentMessage.RUN_REQUIRED`. Upgrade Kubb Studio and its agents together. An agent no longer finds the generations an earlier version kept on disk, and removes their files. A Studio that still sends `jobId` is told that it is older than the agent. `kubb studio` now says run where it said job, such as `Ready for runs`. ([#4876](https://github.com/kubb-labs/kubb/pull/4876), [`f7e2c2b`](https://github.com/kubb-labs/kubb/commit/f7e2c2b91afe6d4c63c6dcfb9e3ef930e1e1d10f))
- Update `yuku` to 0.29. Generated code stays the same.
  
  - Compiles an `enum` declared inside a function to an object. `unplugin-kubb` dropped it before. ([#4880](https://github.com/kubb-labs/kubb/pull/4880), [`fbf24ab`](https://github.com/kubb-labs/kubb/commit/fbf24abce17e879ecf37b418be6bb2aa6113d167))

### @kubb/kit

#### Bug Fixes

- Keep `if`/`then`/`else`, `dependentRequired` and `dependentSchemas` of an inline `allOf` member in the schema a `$ref` resolves to. ([#4879](https://github.com/kubb-labs/kubb/pull/4879), [`5b11806`](https://github.com/kubb-labs/kubb/commit/5b11806307cde4d3bb07c1c87ad4842f6eaaf093))
  
  - Keeps `additionalProperties`, `patternProperties`, `propertyNames`, `minProperties`, `maxProperties` and `nullable` of such a member too.
  - Reads `if`/`then`/`else` next to `allOf` and `properties` once, where the same check ran twice.
  
  ```diff
  - export const petSchema = z.discriminatedUnion('kind', [
  -   catSchema.extend({ kind: z.enum(['cat']) }),
  + export const petSchema = z.union([
  +   catSchema.and(z.object({ kind: z.enum(['cat']) })),
  ```

### @kubb/parser-ts

#### Bug Fixes

- Update `yuku` to 0.29. Generated code stays the same.
  
  - Compiles an `enum` declared inside a function to an object. `unplugin-kubb` dropped it before. ([#4880](https://github.com/kubb-labs/kubb/pull/4880), [`fbf24ab`](https://github.com/kubb-labs/kubb/commit/fbf24abce17e879ecf37b418be6bb2aa6113d167))

### @kubb/studio

#### Features

- Breaking for the Studio connection: `jobId` is now `runId` in every command, event and result of `@kubb/studio`, and `AgentMessage.JOB_REQUIRED` is now `AgentMessage.RUN_REQUIRED`. Upgrade Kubb Studio and its agents together. An agent no longer finds the generations an earlier version kept on disk, and removes their files. A Studio that still sends `jobId` is told that it is older than the agent. `kubb studio` now says run where it said job, such as `Ready for runs`. ([#4876](https://github.com/kubb-labs/kubb/pull/4876), [`f7e2c2b`](https://github.com/kubb-labs/kubb/commit/f7e2c2b91afe6d4c63c6dcfb9e3ef930e1e1d10f))
- `kubb studio snapshot` sends the repository and the pull request of a GitHub Actions run as `repository` and `pullRequestNumber` in the upload metadata. It also sends `Prefer: respond-async`. When Kubb Studio answers `202`, it polls `GET /v1/snapshots/{id}` until the snapshot is stored, and fails when storing failed or after 5 minutes. ([#4873](https://github.com/kubb-labs/kubb/pull/4873), [`e46f4af`](https://github.com/kubb-labs/kubb/commit/e46f4af8c43db21e572bc7ccdb0e32af6d41601a))

#### Bug Fixes

- Update `yuku` to 0.29. Generated code stays the same.
  
  - Compiles an `enum` declared inside a function to an object. `unplugin-kubb` dropped it before. ([#4880](https://github.com/kubb-labs/kubb/pull/4880), [`fbf24ab`](https://github.com/kubb-labs/kubb/commit/fbf24abce17e879ecf37b418be6bb2aa6113d167))

### unplugin-kubb

#### Bug Fixes

- Update `yuku` to 0.29. Generated code stays the same.
  
  - Compiles an `enum` declared inside a function to an object. `unplugin-kubb` dropped it before. ([#4880](https://github.com/kubb-labs/kubb/pull/4880), [`fbf24ab`](https://github.com/kubb-labs/kubb/commit/fbf24abce17e879ecf37b418be6bb2aa6113d167))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.29.5 — Dec 3, 2026

### @kubb/adapter-oas

#### Bug Fixes

- With `discriminator: 'propagate'`, propagate a discriminator declared on a property or on array `items` of a component schema. Each `$ref` member, such as `TargetOne`, now gets the required discriminant property, such as `type: 'one'`, the same as for a discriminator at the root of a schema. ([#4872](https://github.com/kubb-labs/kubb/pull/4872), [`2b881ad`](https://github.com/kubb-labs/kubb/commit/2b881ad0cc6c68b305805343012ecd5138e3523a))

### @kubb/parser-ts

#### Bug Fixes

- Speed up inlining on large specs by reading a function's body as statements inside a function, where `return` is allowed. Before, each client body failed to parse and was parsed four more times before falling back, so a 1,200-operation spec spent 4,800 extra parses. The generated output does not change. ([#4870](https://github.com/kubb-labs/kubb/pull/4870), [`fc4ce7b`](https://github.com/kubb-labs/kubb/commit/fc4ce7b7f9aa20788512eb09d8e83d87771026bc))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.29.4 — Dec 2, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Close a `prefixItems` tuple when `maxItems` is no larger than its length. The tuple node gets no `rest` and keeps only the first `maxItems` items, so plugins such as `@kubb/plugin-zod` and `@kubb/plugin-valibot` print a closed tuple like the TypeScript type. ([#4865](https://github.com/kubb-labs/kubb/pull/4865), [`d4ae239`](https://github.com/kubb-labs/kubb/commit/d4ae239cc2ce839c94233676a549b57cf4ef2eb7))
  
  ```diff
  - export const coordinateSchema = z.tuple([z.number(), z.number()], z.unknown())
  + export const coordinateSchema = z.tuple([z.number(), z.number()])
  ```

### @kubb/studio

#### Bug Fixes

- Remove the shared `sandbox` and `global` agent kinds. Kubb Studio now runs its free sandbox in the browser, and a hosted agent is always `managed`.
  
  - `AgentType` is `'user' | 'local' | 'ci' | 'managed'`, and `PairingAgentType` is `'local' | 'user'`.
  - `AgentConnectInfo` has no `sandbox` flag. Studio's `managed` flag is the only one that lets it send the spec.
  - An agent keeps every generation in its project cache until the `KUBB_AGENT_MAX_GENERATIONS` caps push it out. The 15-minute lifetime of sandbox output is gone.
  - `AgentMessage.SANDBOX_INPUT_ONLY` is removed.
  - Add `serveAgent`, which serves the agent's commands to one local peer over a transport, with no pairing, token or reconnect. `lineTransport` carries it over a byte stream such as a socket or stdin and stdout. ([#4862](https://github.com/kubb-labs/kubb/pull/4862), [`96e06d9`](https://github.com/kubb-labs/kubb/commit/96e06d9a1c7e2de75d896b093c335e3133aec6ce))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.29.3 — Dec 1, 2026

### @kubb/adapter-oas

#### Bug Fixes

- `adapterOas` checks the spec only with `validate: true`, which makes `kubb generate` about 0.5 s faster on a large spec. ([#4856](https://github.com/kubb-labs/kubb/pull/4856), [`43f058b`](https://github.com/kubb-labs/kubb/commit/43f058b20d8443578ce212bf510ed73bf8b77ec6))
  
  - Generates the same files and exits with the same code. Only the `KUBB_INVALID_SPEC` warnings no longer print by default.
  - Run `kubb validate` to check a spec on its own, for example in CI before `kubb generate`.
  
  ```diff
  - adapter: adapterOas(),
  + adapter: adapterOas({ validate: true }),
  ```

### @kubb/cli

#### Bug Fixes

- `kubb generate` starts about 12 ms sooner on macOS, with the same output.
  
  - Only `generate --watch`, `studio` and `mcp` name the process `Kubb`. Setting the title costs about 10 ms on macOS, so a one-shot command now shows up as `node` while it runs.
  - The `--check` output check and its `diff` dependency load only with `--check` or `--diff`. ([#4860](https://github.com/kubb-labs/kubb/pull/4860), [`d589625`](https://github.com/kubb-labs/kubb/commit/d589625b2cb10b6b7d97b381eca31a9645ee62be))

### kubb

#### Bug Fixes

- `kubb generate` starts about 12 ms sooner on macOS, with the same output.
  
  - Only `generate --watch`, `studio` and `mcp` name the process `Kubb`. Setting the title costs about 10 ms on macOS, so a one-shot command now shows up as `node` while it runs.
  - The `--check` output check and its `diff` dependency load only with `--check` or `--diff`. ([#4860](https://github.com/kubb-labs/kubb/pull/4860), [`d589625`](https://github.com/kubb-labs/kubb/commit/d589625b2cb10b6b7d97b381eca31a9645ee62be))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.29.2 — Nov 30, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Bundle external `$ref`s with `api-ref-bundler` 1.0.0, which fixes a prototype pollution bypass (CWE-1321).
  
  - Resolves an absolute-path `$ref` to the file it names, so a file outside the allowed folders now reports `KUBB_ACCESS_REFUSED` instead of `KUBB_REF_NOT_FOUND`. ([#4849](https://github.com/kubb-labs/kubb/pull/4849), [`0dadb09`](https://github.com/kubb-labs/kubb/commit/0dadb096d144174df0a0abae10144f49778d43f7))

### @kubb/cli

#### Bug Fixes

- `kubb generate --check` on Windows no longer reports the root barrel as deleted when `output.clean` is on. ([#4852](https://github.com/kubb-labs/kubb/pull/4852), [`8d29f0d`](https://github.com/kubb-labs/kubb/commit/8d29f0d1cf707db43956c9a74186e6df8b5e3d80))

### Contributors

Thanks to everyone who contributed to this release:

[@kubb-bot](https://github.com/kubb-bot), [@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.29.1 — Nov 30, 2026

### @kubb/cli

#### Bug Fixes

- `kubb_generate` and `kubb studio snapshot` print the change summary `kubb generate` prints, such as `3 modified · +11 −7`. `kubb_generate` reports progress per plugin, and a failed `kubb studio snapshot --json` prints its diagnostics as JSON. ([#4846](https://github.com/kubb-labs/kubb/pull/4846), [`20cee76`](https://github.com/kubb-labs/kubb/commit/20cee765f00d292fdee8f761108bd613afce5271))

### @kubb/mcp

#### Bug Fixes

- `kubb_generate` and `kubb studio snapshot` print the change summary `kubb generate` prints, such as `3 modified · +11 −7`. `kubb_generate` reports progress per plugin, and a failed `kubb studio snapshot --json` prints its diagnostics as JSON. ([#4846](https://github.com/kubb-labs/kubb/pull/4846), [`20cee76`](https://github.com/kubb-labs/kubb/commit/20cee765f00d292fdee8f761108bd613afce5271))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.29.0 — Nov 29, 2026

### @kubb/adapter-oas

#### Features

- Adapter-oas schema and validation additions:
  
  - Leave inherited and referenced `readOnly` keys out of requests and `writeOnly` keys out of responses.
  - Validate OpenAPI 3.2 documents, so `kubb validate` reports their problems. ([#4833](https://github.com/kubb-labs/kubb/pull/4833), [`a456a18`](https://github.com/kubb-labs/kubb/commit/a456a18474110b728b7015ca6db55e098f1feae9))
- Add a `security` option to `kubb.config.ts` that sets which local files and hosts Kubb may read. ([#4842](https://github.com/kubb-labs/kubb/pull/4842), [`cdad747`](https://github.com/kubb-labs/kubb/commit/cdad7474dac349dc28a958a918480d15f0227d23))
  
  - Refuse secret files such as `.env`, keys, and `credentials.json` with `KUBB_ACCESS_REFUSED`, on a Kubb Studio agent and in the MCP server too.
  - Add `createHarness` to `@kubb/core` and `@kubb/kit`, with a custom `Transport` in place of `nodeTransport`.
  - Remove the `fileRefs` option of `createKubb`, `Kubb.generate`, and the adapter. Pass a `harness` from `createHarness` instead.
  
  ```ts
  export default defineConfig({
    security: {
      net: { allow: ['specs.corp.internal'] },
    },
  })
  ```
- Core parse result changes:
  
  - `parse` returns `{ node, document, sources }`, so overlapping parses no longer overwrite each other. Read the AST from `.node`. Kubb still runs an adapter that returns a bare `InputNode`.
  - Deprecate `adapter.document` and `adapter.sources`. Return them from `parse` instead.
  - Add `driver.input` with the parsed `node` and its `sources`, and `sources` on `BuildOutput`.
  - Deprecate `driver.inputNode`. Use `driver.input` instead. Removed in v6. ([#4833](https://github.com/kubb-labs/kubb/pull/4833), [`a456a18`](https://github.com/kubb-labs/kubb/commit/a456a18474110b728b7015ca6db55e098f1feae9))

#### Bug Fixes

- Faster code frames and updated docs:
  
  - Code frames reuse the parsed spec, and long-lived hosts free idle cached specs.
  - The README and package description say the adapter returns an `InputNode`. ([#4835](https://github.com/kubb-labs/kubb/pull/4835), [`9678588`](https://github.com/kubb-labs/kubb/commit/9678588856294a26290bc0d4b93a97bf806a0d61))
- Report a spec `format` such as `constructor` or `toString` as unsupported. ([#4832](https://github.com/kubb-labs/kubb/pull/4832), [`14fa006`](https://github.com/kubb-labs/kubb/commit/14fa0069c265866932dcdb72be03d52c0d9b20a0))
- Adapter-oas parsing fixes:
  
  - Keep a property named `__proto__` when merging `allOf` members.
  - A bare schema name in a discriminator `mapping` now narrows union members like a `$ref`.
  - A collision suffix that is already taken counts up, such as `PetSchema2`, instead of losing a schema.
  - Find an `$id` or `$anchor` inside an `x-` named header, parameter or response.
  - A property named like a keyword keeps its `default`, `example` and `x-` keys.
  - `kubb validate` reports the same problems as the build, without color codes.
  - `kubb validate` reports a validator failure as `KUBB_INVALID_SPEC`.
  - `discriminator: 'propagate'` also pins the property on a child renamed by a collision.
  - A `$ref` to a boolean `false` schema generates `never`.
  - A missing `$ref` file under a refused path is reported as not found. ([#4833](https://github.com/kubb-labs/kubb/pull/4833), [`a456a18`](https://github.com/kubb-labs/kubb/commit/a456a18474110b728b7015ca6db55e098f1feae9))

### @kubb/ast

#### Features

- `combineImports` drops an import whose name only appears inside a longer identifier. ([#4833](https://github.com/kubb-labs/kubb/pull/4833), [`a456a18`](https://github.com/kubb-labs/kubb/commit/a456a18474110b728b7015ca6db55e098f1feae9))

#### Bug Fixes

- Faster cycle detection and updated docs:
  
  - `ast.graph.getCircularNames` runs in linear time and stays fast on large specs.
  - The README node tree matches the current nodes and schema types. ([#4835](https://github.com/kubb-labs/kubb/pull/4835), [`9678588`](https://github.com/kubb-labs/kubb/commit/9678588856294a26290bc0d4b93a97bf806a0d61))
- AST fixes and docs:
  
  - `ast.json.parse` throws `Cannot read this AST JSON` for a truncated or edited file.
  - Document how to copy import and export nodes, and the `parent` option of `transform` and `collect`. ([#4832](https://github.com/kubb-labs/kubb/pull/4832), [`14fa006`](https://github.com/kubb-labs/kubb/commit/14fa0069c265866932dcdb72be03d52c0d9b20a0))

### @kubb/cli

#### Features

- Studio worker and project changes:
  
  - Set `KUBB_STUDIO_CONTROL_PORT` to choose the `kubb studio start` worker port.
  - `kubb studio` identifies a project by its config folder, so subfolders reuse its pairing. A project paired from a subfolder with an older CLI pairs again once. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))
- Remove `--allow-file-refs` from `kubb studio`: `security` in the config now sets what a `$ref` may read. ([#4842](https://github.com/kubb-labs/kubb/pull/4842), [`cdad747`](https://github.com/kubb-labs/kubb/commit/cdad7474dac349dc28a958a918480d15f0227d23))
  
  - Drop `allowFileRefs` from the permissions an agent reports to Kubb Studio.
  
  ```diff
  - npx kubb studio connect --allow-file-refs
  + // kubb.config.ts
  + security: { read: { allow: ['../shared-schemas'] }, net: { allow: ['specs.corp.internal'] } }
  ```

#### Bug Fixes

- Only `kubb studio snapshot` takes `--token` now, and the flag is deprecated. Set `KUBB_TOKEN` instead, since a flag shows the key in the process list and the shell history. ([#4831](https://github.com/kubb-labs/kubb/pull/4831), [`dfa2036`](https://github.com/kubb-labs/kubb/commit/dfa20365f7e2bec99a7fedd8e68eed9fb4b9700e))
- Apply the `security` rules of the config in `kubb validate`, and check the hosts of the version check and registry requests the same way. ([#4842](https://github.com/kubb-labs/kubb/pull/4842), [`cdad747`](https://github.com/kubb-labs/kubb/commit/cdad7474dac349dc28a958a918480d15f0227d23))
- CLI exit and watch fixes:
  
  - A failed `kubb generate`, `kubb validate`, or `kubb init` keeps its exit code.
  - Ctrl+C in `kubb generate --watch` stops the watcher even while a spinner runs.
  - `kubb generate --watch --reporter json` prints one JSON document when watching ends.
  - In `kubb generate --watch`, `SIGINT` and `SIGTERM` exit with code 130 or 143 instead of 0.
  - A config parser crash is no longer reported as an unsupported platform.
  - `kubb remove` keeps a package installed when it cannot read the edited config back.
  - `kubb studio stop` says when no background connection is running.
  - `kubb studio status` stays accurate after one failed write of the worker state. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))
- Lighter `kubb studio` logging, telemetry, and docs:
  
  - Writing the `kubb studio` worker log no longer blocks the connection or a generation.
  - A full worker log rotates to `worker.log.1`.
  - `kubb generate` sends one telemetry event per run, and `--watch` sends one for its first build.
  - The README lists every command and flag. Use `--verbose`, not `-v`, for verbose output. ([#4835](https://github.com/kubb-labs/kubb/pull/4835), [`9678588`](https://github.com/kubb-labs/kubb/commit/9678588856294a26290bc0d4b93a97bf806a0d61))
- The update check no longer sends a registry request after `kubb generate` finishes. ([#4832](https://github.com/kubb-labs/kubb/pull/4832), [`14fa006`](https://github.com/kubb-labs/kubb/commit/14fa0069c265866932dcdb72be03d52c0d9b20a0))
- Clearer build failures and reports:
  
  - A throwing plugin listener fails only that plugin, with `KUBB_PLUGIN_FAILED`.
  - Reporters from `createReporter` get `reset`, so aborted runs never leak into the next report.
  - Known CLI and Studio errors report their own diagnostic code instead of `KUBB_UNKNOWN`. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))
- Fail with `KUBB_INVALID_CONFIG` on a missing config, missing `output.path`, or unknown `output.format` or `output.lint` tool. `kubb generate --check` and `assertValidConfig(config)` from `kubb/kit` run the same check. ([#4832](https://github.com/kubb-labs/kubb/pull/4832), [`14fa006`](https://github.com/kubb-labs/kubb/commit/14fa0069c265866932dcdb72be03d52c0d9b20a0))
- Core build and lockfile fixes:
  
  - `kubb:setup:end` and `kubb:hooks:end` now fire when setup fails or a run aborts.
  - `fsStorage` keys and git inputs read the working directory and environment from `host`.
  - `kubb-lock.json` is read through the config's storage.
  - `output.postGenerate` keeps a quoted argument such as `--flag="a b"` as one argument.
  - The `file` and `html` reporters print nothing at the `silent` log level. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))
- Steadier lockfile hashes and shared configs:
  
  - Shared schema detection no longer overflows the stack on a very long chain of refs.
  - The `kubb-lock.json` hash ignores a `package.json` above the workspace root. A project with such a file gets a new hash on its next run.
  - The update notice says to run `npm install -D kubb@latest`.
  - The published package no longer lists files that do not exist.
  - The README lists the `@kubb/core` exports and installs `kubb` for `defineConfig`. ([#4835](https://github.com/kubb-labs/kubb/pull/4835), [`9678588`](https://github.com/kubb-labs/kubb/commit/9678588856294a26290bc0d4b93a97bf806a0d61))
- Rename the agent type `cli` to `local`, the name Kubb Studio now uses for an agent on your own machine. ([#4842](https://github.com/kubb-labs/kubb/pull/4842), [`cdad747`](https://github.com/kubb-labs/kubb/commit/cdad7474dac349dc28a958a918480d15f0227d23))
  
  ```diff
  - pairAgent({ type: 'cli', ... })
  + pairAgent({ type: 'local', ... })
  ```
- Enabling or removing a disabled plugin whose `// kubb:disabled` block was edited by hand is refused, and the config file stays as it is. ([#4831](https://github.com/kubb-labs/kubb/pull/4831), [`dfa2036`](https://github.com/kubb-labs/kubb/commit/dfa20365f7e2bec99a7fedd8e68eed9fb4b9700e))

### @kubb/core

#### Features

- Add a `security` option to `kubb.config.ts` that sets which local files and hosts Kubb may read. ([#4842](https://github.com/kubb-labs/kubb/pull/4842), [`cdad747`](https://github.com/kubb-labs/kubb/commit/cdad7474dac349dc28a958a918480d15f0227d23))
  
  - Refuse secret files such as `.env`, keys, and `credentials.json` with `KUBB_ACCESS_REFUSED`, on a Kubb Studio agent and in the MCP server too.
  - Add `createHarness` to `@kubb/core` and `@kubb/kit`, with a custom `Transport` in place of `nodeTransport`.
  - Remove the `fileRefs` option of `createKubb`, `Kubb.generate`, and the adapter. Pass a `harness` from `createHarness` instead.
  
  ```ts
  export default defineConfig({
    security: {
      net: { allow: ['specs.corp.internal'] },
    },
  })
  ```
- Core parse result changes:
  
  - `parse` returns `{ node, document, sources }`, so overlapping parses no longer overwrite each other. Read the AST from `.node`. Kubb still runs an adapter that returns a bare `InputNode`.
  - Deprecate `adapter.document` and `adapter.sources`. Return them from `parse` instead.
  - Add `driver.input` with the parsed `node` and its `sources`, and `sources` on `BuildOutput`.
  - Deprecate `driver.inputNode`. Use `driver.input` instead. Removed in v6. ([#4833](https://github.com/kubb-labs/kubb/pull/4833), [`a456a18`](https://github.com/kubb-labs/kubb/commit/a456a18474110b728b7015ca6db55e098f1feae9))
- Clearer build failures and reports:
  
  - A throwing plugin listener fails only that plugin, with `KUBB_PLUGIN_FAILED`.
  - Reporters from `createReporter` get `reset`, so aborted runs never leak into the next report.
  - Known CLI and Studio errors report their own diagnostic code instead of `KUBB_UNKNOWN`. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))
- Fail with `KUBB_INVALID_CONFIG` on a missing config, missing `output.path`, or unknown `output.format` or `output.lint` tool. `kubb generate --check` and `assertValidConfig(config)` from `kubb/kit` run the same check. ([#4832](https://github.com/kubb-labs/kubb/pull/4832), [`14fa006`](https://github.com/kubb-labs/kubb/commit/14fa0069c265866932dcdb72be03d52c0d9b20a0))
- Add `runCommand` and the `kubb:command*:*` events. `runHook`, `HookResult`, `RunHookOptions`, `KubbHook*Context` and the `kubb:hook*:*` events are deprecated and removed in v6. ([#4837](https://github.com/kubb-labs/kubb/pull/4837), [`f7eb09a`](https://github.com/kubb-labs/kubb/commit/f7eb09a88afab671a9287ab9c084f0e80d0ff662))

#### Bug Fixes

- Core build and lockfile fixes:
  
  - `kubb:setup:end` and `kubb:hooks:end` now fire when setup fails or a run aborts.
  - `fsStorage` keys and git inputs read the working directory and environment from `host`.
  - `kubb-lock.json` is read through the config's storage.
  - `output.postGenerate` keeps a quoted argument such as `--flag="a b"` as one argument.
  - The `file` and `html` reporters print nothing at the `silent` log level. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))
- Steadier lockfile hashes and shared configs:
  
  - Shared schema detection no longer overflows the stack on a very long chain of refs.
  - The `kubb-lock.json` hash ignores a `package.json` above the workspace root. A project with such a file gets a new hash on its next run.
  - The update notice says to run `npm install -D kubb@latest`.
  - The published package no longer lists files that do not exist.
  - The README lists the `@kubb/core` exports and installs `kubb` for `defineConfig`. ([#4835](https://github.com/kubb-labs/kubb/pull/4835), [`9678588`](https://github.com/kubb-labs/kubb/commit/9678588856294a26290bc0d4b93a97bf806a0d61))
- The public-only checks now refuse the NAT64 local-use, discard, Teredo, and 6to4 IPv6 ranges, which can reach a private IPv4 address. ([#4831](https://github.com/kubb-labs/kubb/pull/4831), [`dfa2036`](https://github.com/kubb-labs/kubb/commit/dfa20365f7e2bec99a7fedd8e68eed9fb4b9700e))
- Write a barrel with any extension, such as `index.py`, after the other files at its path length. ([#4833](https://github.com/kubb-labs/kubb/pull/4833), [`a456a18`](https://github.com/kubb-labs/kubb/commit/a456a18474110b728b7015ca6db55e098f1feae9))
- Core deprecations and fixes:
  
  - Deprecate `BuildOutput.driver`. Read `files`, `input`, and `storage` from the result instead.
  - Deprecate `assertPluginOption` in `@kubb/core`. Import it from `kubb/kit`. Kubb v6 removes it from `@kubb/core`.
  - `memoryStorage` now returns `readKeys(base)` paths relative to `base`, like `fsStorage`.
  - `memoryStorage` `empty(base)` no longer clears sibling folders such as `gen2/`.
  - Fail with `KUBB_INVALID_PLUGIN_OPTIONS` on an invalid `include`, `exclude`, or `override` filter. ([#4832](https://github.com/kubb-labs/kubb/pull/4832), [`14fa006`](https://github.com/kubb-labs/kubb/commit/14fa0069c265866932dcdb72be03d52c0d9b20a0))

### @kubb/kit

#### Features

- Add a `security` option to `kubb.config.ts` that sets which local files and hosts Kubb may read. ([#4842](https://github.com/kubb-labs/kubb/pull/4842), [`cdad747`](https://github.com/kubb-labs/kubb/commit/cdad7474dac349dc28a958a918480d15f0227d23))
  
  - Refuse secret files such as `.env`, keys, and `credentials.json` with `KUBB_ACCESS_REFUSED`, on a Kubb Studio agent and in the MCP server too.
  - Add `createHarness` to `@kubb/core` and `@kubb/kit`, with a custom `Transport` in place of `nodeTransport`.
  - Remove the `fileRefs` option of `createKubb`, `Kubb.generate`, and the adapter. Pass a `harness` from `createHarness` instead.
  
  ```ts
  export default defineConfig({
    security: {
      net: { allow: ['specs.corp.internal'] },
    },
  })
  ```
- Core parse result changes:
  
  - `parse` returns `{ node, document, sources }`, so overlapping parses no longer overwrite each other. Read the AST from `.node`. Kubb still runs an adapter that returns a bare `InputNode`.
  - Deprecate `adapter.document` and `adapter.sources`. Return them from `parse` instead.
  - Add `driver.input` with the parsed `node` and its `sources`, and `sources` on `BuildOutput`.
  - Deprecate `driver.inputNode`. Use `driver.input` instead. Removed in v6. ([#4833](https://github.com/kubb-labs/kubb/pull/4833), [`a456a18`](https://github.com/kubb-labs/kubb/commit/a456a18474110b728b7015ca6db55e098f1feae9))
- Fail with `KUBB_INVALID_CONFIG` on a missing config, missing `output.path`, or unknown `output.format` or `output.lint` tool. `kubb generate --check` and `assertValidConfig(config)` from `kubb/kit` run the same check. ([#4832](https://github.com/kubb-labs/kubb/pull/4832), [`14fa006`](https://github.com/kubb-labs/kubb/commit/14fa0069c265866932dcdb72be03d52c0d9b20a0))
- Resolver lookup errors:
  
  - `getResolver(name)` throws `KUBB_PLUGIN_NOT_FOUND` when no plugin provides that name.
  - `setResolver` warns with `KUBB_PLUGIN_WARNING` when another plugin already read the default resolver. ([#4833](https://github.com/kubb-labs/kubb/pull/4833), [`a456a18`](https://github.com/kubb-labs/kubb/commit/a456a18474110b728b7015ca6db55e098f1feae9))

#### Bug Fixes

- Core deprecations and fixes:
  
  - Deprecate `BuildOutput.driver`. Read `files`, `input`, and `storage` from the result instead.
  - Deprecate `assertPluginOption` in `@kubb/core`. Import it from `kubb/kit`. Kubb v6 removes it from `@kubb/core`.
  - `memoryStorage` now returns `readKeys(base)` paths relative to `base`, like `fsStorage`.
  - `memoryStorage` `empty(base)` no longer clears sibling folders such as `gen2/`.
  - Fail with `KUBB_INVALID_PLUGIN_OPTIONS` on an invalid `include`, `exclude`, or `override` filter. ([#4832](https://github.com/kubb-labs/kubb/pull/4832), [`14fa006`](https://github.com/kubb-labs/kubb/commit/14fa0069c265866932dcdb72be03d52c0d9b20a0))
- Kit filter and file name fixes:
  
  - An operation-based `include` now runs after macros, so retagged operations keep their schemas.
  - The `Operation` file suffix follows the active resolver's schema file names, including custom `file.name`. ([#4833](https://github.com/kubb-labs/kubb/pull/4833), [`a456a18`](https://github.com/kubb-labs/kubb/commit/a456a18474110b728b7015ca6db55e098f1feae9))
- The README and macro examples use `ast.factory` and `ast.macro.apply`. ([#4835](https://github.com/kubb-labs/kubb/pull/4835), [`9678588`](https://github.com/kubb-labs/kubb/commit/9678588856294a26290bc0d4b93a97bf806a0d61))
- The READMEs install `kubb` as a dev dependency. ([#4835](https://github.com/kubb-labs/kubb/pull/4835), [`9678588`](https://github.com/kubb-labs/kubb/commit/9678588856294a26290bc0d4b93a97bf806a0d61))

### @kubb/mcp

#### Features

- `kubb_validate`, `kubb_generate`, and `kubb_init` refuse a git `inputPath` and a local one outside the working directory. `kubb_generate` also refuses a config whose own `input` is a git input or a path that leads outside the working directory. `kubb_generate` and `kubb_validate` read every spec, including the `input` a config names, from public hosts only and with `$ref` files inside the working directory, and `kubb_init` checks an existing spec this way before it writes the config. ([#4831](https://github.com/kubb-labs/kubb/pull/4831), [`dfa2036`](https://github.com/kubb-labs/kubb/commit/dfa20365f7e2bec99a7fedd8e68eed9fb4b9700e))

#### Bug Fixes

- Add a `security` option to `kubb.config.ts` that sets which local files and hosts Kubb may read. ([#4842](https://github.com/kubb-labs/kubb/pull/4842), [`cdad747`](https://github.com/kubb-labs/kubb/commit/cdad7474dac349dc28a958a918480d15f0227d23))
  
  - Refuse secret files such as `.env`, keys, and `credentials.json` with `KUBB_ACCESS_REFUSED`, on a Kubb Studio agent and in the MCP server too.
  - Add `createHarness` to `@kubb/core` and `@kubb/kit`, with a custom `Transport` in place of `nodeTransport`.
  - Remove the `fileRefs` option of `createKubb`, `Kubb.generate`, and the adapter. Pass a `harness` from `createHarness` instead.
  
  ```ts
  export default defineConfig({
    security: {
      net: { allow: ['specs.corp.internal'] },
    },
  })
  ```
- Fail with `KUBB_INVALID_CONFIG` on a missing config, missing `output.path`, or unknown `output.format` or `output.lint` tool. `kubb generate --check` and `assertValidConfig(config)` from `kubb/kit` run the same check. ([#4832](https://github.com/kubb-labs/kubb/pull/4832), [`14fa006`](https://github.com/kubb-labs/kubb/commit/14fa0069c265866932dcdb72be03d52c0d9b20a0))
- MCP server fixes:
  
  - A `kubb` CLI that fails to start no longer leaves the 10-minute timer running.
  - `kubb_generate` returns at most 30,000 characters, with the diagnostics first.
  - `kubb_init` never overwrites a `kubb.config.ts` another process creates at the same moment. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))
- Clearer tool guidance:
  
  - `kubb_init` tells you to install Kubb with `npm install -D kubb`.
  - The `kubb_diff` description says the `summary` format runs `kubb generate --check`. ([#4835](https://github.com/kubb-labs/kubb/pull/4835), [`9678588`](https://github.com/kubb-labs/kubb/commit/9678588856294a26290bc0d4b93a97bf806a0d61))

### @kubb/parser-ts

#### Bug Fixes

- A TypeScript install that fails to load now reports its own error under `KUBB_MODULE_NOT_FOUND`. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))

### @kubb/plugin-barrel

#### Features

- `@kubb/plugin-barrel` now needs `@kubb/ast` and `@kubb/core` as peer dependencies, which a `kubb` install already provides. ([#4835](https://github.com/kubb-labs/kubb/pull/4835), [`9678588`](https://github.com/kubb-labs/kubb/commit/9678588856294a26290bc0d4b93a97bf806a0d61))

### @kubb/renderer-jsx

#### Features

- A component that returns a Promise, React element, or plain object now fails with `KUBB_RENDER_FAILED`. Keep components synchronous and set `jsxImportSource` to `@kubb/renderer-jsx`. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))

### @kubb/studio

#### Features

- Clearer build failures and reports:
  
  - A throwing plugin listener fails only that plugin, with `KUBB_PLUGIN_FAILED`.
  - Reporters from `createReporter` get `reset`, so aborted runs never leak into the next report.
  - Known CLI and Studio errors report their own diagnostic code instead of `KUBB_UNKNOWN`. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))
- Rename the agent type `cli` to `local`, the name Kubb Studio now uses for an agent on your own machine. ([#4842](https://github.com/kubb-labs/kubb/pull/4842), [`cdad747`](https://github.com/kubb-labs/kubb/commit/cdad7474dac349dc28a958a918480d15f0227d23))
  
  ```diff
  - pairAgent({ type: 'cli', ... })
  + pairAgent({ type: 'local', ... })
  ```
- Remove `--allow-file-refs` from `kubb studio`: `security` in the config now sets what a `$ref` may read. ([#4842](https://github.com/kubb-labs/kubb/pull/4842), [`cdad747`](https://github.com/kubb-labs/kubb/commit/cdad7474dac349dc28a958a918480d15f0227d23))
  
  - Drop `allowFileRefs` from the permissions an agent reports to Kubb Studio.
  
  ```diff
  - npx kubb studio connect --allow-file-refs
  + // kubb.config.ts
  + security: { read: { allow: ['../shared-schemas'] }, net: { allow: ['specs.corp.internal'] } }
  ```
- Config saves and extension commands refuse with `AgentMessage` constants, so Kubb Studio must match those instead of the old text. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))

#### Bug Fixes

- Add a `security` option to `kubb.config.ts` that sets which local files and hosts Kubb may read. ([#4842](https://github.com/kubb-labs/kubb/pull/4842), [`cdad747`](https://github.com/kubb-labs/kubb/commit/cdad7474dac349dc28a958a918480d15f0227d23))
  
  - Refuse secret files such as `.env`, keys, and `credentials.json` with `KUBB_ACCESS_REFUSED`, on a Kubb Studio agent and in the MCP server too.
  - Add `createHarness` to `@kubb/core` and `@kubb/kit`, with a custom `Transport` in place of `nodeTransport`.
  - Remove the `fileRefs` option of `createKubb`, `Kubb.generate`, and the adapter. Pass a `harness` from `createHarness` instead.
  
  ```ts
  export default defineConfig({
    security: {
      net: { allow: ['specs.corp.internal'] },
    },
  })
  ```
- Studio generation and save fixes:
  
  - A staging directory that cannot be removed no longer blocks later generations or reconnects.
  - A failed config write on save now restores the spec files it replaced. ([#4837](https://github.com/kubb-labs/kubb/pull/4837), [`f7eb09a`](https://github.com/kubb-labs/kubb/commit/f7eb09a88afab671a9287ab9c084f0e80d0ff662))
- CLI exit and watch fixes:
  
  - A failed `kubb generate`, `kubb validate`, or `kubb init` keeps its exit code.
  - Ctrl+C in `kubb generate --watch` stops the watcher even while a spinner runs.
  - `kubb generate --watch --reporter json` prints one JSON document when watching ends.
  - In `kubb generate --watch`, `SIGINT` and `SIGTERM` exit with code 130 or 143 instead of 0.
  - A config parser crash is no longer reported as an unsupported platform.
  - `kubb remove` keeps a package installed when it cannot read the edited config back.
  - `kubb studio stop` says when no background connection is running.
  - `kubb studio status` stays accurate after one failed write of the worker state. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))
- Core build and lockfile fixes:
  
  - `kubb:setup:end` and `kubb:hooks:end` now fire when setup fails or a run aborts.
  - `fsStorage` keys and git inputs read the working directory and environment from `host`.
  - `kubb-lock.json` is read through the config's storage.
  - `output.postGenerate` keeps a quoted argument such as `--flag="a b"` as one argument.
  - The `file` and `html` reporters print nothing at the `silent` log level. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))
- Enabling or removing a disabled plugin whose `// kubb:disabled` block was edited by hand is refused, and the config file stays as it is. ([#4831](https://github.com/kubb-labs/kubb/pull/4831), [`dfa2036`](https://github.com/kubb-labs/kubb/commit/dfa20365f7e2bec99a7fedd8e68eed9fb4b9700e))
- A token refresh during a sandbox or managed Studio generation no longer fails. ([#4831](https://github.com/kubb-labs/kubb/pull/4831), [`dfa2036`](https://github.com/kubb-labs/kubb/commit/dfa20365f7e2bec99a7fedd8e68eed9fb4b9700e))
- An agent no longer sends Kubb Studio the fragment of a URL input or query parameters that look like credentials, such as `token` or `X-Amz-Signature`. ([#4831](https://github.com/kubb-labs/kubb/pull/4831), [`dfa2036`](https://github.com/kubb-labs/kubb/commit/dfa20365f7e2bec99a7fedd8e68eed9fb4b9700e))
- Studio reliability fixes:
  
  - Generations saved at the same moment no longer lose index entries or exceed limits.
  - An extension that fails to load reports its own error instead of a not-found code.
  - Terminal escape codes are removed from every error, diagnostic, and hook line sent to Studio. ([#4834](https://github.com/kubb-labs/kubb/pull/4834), [`9f7b6f8`](https://github.com/kubb-labs/kubb/commit/9f7b6f894a848c25d6611cc437fa8c49e04a14fe))
- Safer agent permissions and complete docs:
  
  - An agent marked both sandbox and managed gets sandbox permissions only.
  - The README lists every permission and explains `allowWrite`. ([#4835](https://github.com/kubb-labs/kubb/pull/4835), [`9678588`](https://github.com/kubb-labs/kubb/commit/9678588856294a26290bc0d4b93a97bf806a0d61))
- Studio input checks:
  
  - Clamp `heartbeatInterval` to at least 1000 ms.
  - Refuse malformed pairing approvals, snapshot responses, and agent commands. ([#4832](https://github.com/kubb-labs/kubb/pull/4832), [`14fa006`](https://github.com/kubb-labs/kubb/commit/14fa0069c265866932dcdb72be03d52c0d9b20a0))
- Refuse an `input` URL from Studio on a host that is not public, such as `localhost`.
  
  - Write a private URL as `input` in `kubb.config.ts` by hand to keep using it. ([#4842](https://github.com/kubb-labs/kubb/pull/4842), [`cdad747`](https://github.com/kubb-labs/kubb/commit/cdad7474dac349dc28a958a918480d15f0227d23))
- A file path from Kubb Studio is refused when a symlink in the project leads outside it. ([#4831](https://github.com/kubb-labs/kubb/pull/4831), [`dfa2036`](https://github.com/kubb-labs/kubb/commit/dfa20365f7e2bec99a7fedd8e68eed9fb4b9700e))

### kubb

#### Bug Fixes

- The READMEs install `kubb` as a dev dependency. ([#4835](https://github.com/kubb-labs/kubb/pull/4835), [`9678588`](https://github.com/kubb-labs/kubb/commit/9678588856294a26290bc0d4b93a97bf806a0d61))
- `defineConfig` from `kubb` no longer loads `unplugin-kubb` or `unplugin`. ([#4837](https://github.com/kubb-labs/kubb/pull/4837), [`f7eb09a`](https://github.com/kubb-labs/kubb/commit/f7eb09a88afab671a9287ab9c084f0e80d0ff662))

### unplugin-kubb

#### Bug Fixes

- Core parse result changes:
  
  - `parse` returns `{ node, document, sources }`, so overlapping parses no longer overwrite each other. Read the AST from `.node`. Kubb still runs an adapter that returns a bare `InputNode`.
  - Deprecate `adapter.document` and `adapter.sources`. Return them from `parse` instead.
  - Add `driver.input` with the parsed `node` and its `sources`, and `sources` on `BuildOutput`.
  - Deprecate `driver.inputNode`. Use `driver.input` instead. Removed in v6. ([#4833](https://github.com/kubb-labs/kubb/pull/4833), [`a456a18`](https://github.com/kubb-labs/kubb/commit/a456a18474110b728b7015ca6db55e098f1feae9))
- Fail with `KUBB_INVALID_CONFIG` on a missing config, missing `output.path`, or unknown `output.format` or `output.lint` tool. `kubb generate --check` and `assertValidConfig(config)` from `kubb/kit` run the same check. ([#4832](https://github.com/kubb-labs/kubb/pull/4832), [`14fa006`](https://github.com/kubb-labs/kubb/commit/14fa0069c265866932dcdb72be03d52c0d9b20a0))
- `defineConfig` from `kubb` no longer loads `unplugin-kubb` or `unplugin`. ([#4837](https://github.com/kubb-labs/kubb/pull/4837), [`f7eb09a`](https://github.com/kubb-labs/kubb/commit/f7eb09a88afab671a9287ab9c084f0e80d0ff662))
- `package.json` lists `@kubb/ast` once, as a dependency. ([#4835](https://github.com/kubb-labs/kubb/pull/4835), [`9678588`](https://github.com/kubb-labs/kubb/commit/9678588856294a26290bc0d4b93a97bf806a0d61))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.28.6 — Nov 28, 2026

### @kubb/studio

#### Bug Fixes

- Build a snapshot's `dist` with the `tsdown` on `PATH` when the project has none, as kubb-labs/action provides it.
  
  - Ignore the project's own `tsdown.config.ts`, and keep its `tsconfig.json` and build target. ([#4830](https://github.com/kubb-labs/kubb/pull/4830), [`911651d`](https://github.com/kubb-labs/kubb/commit/911651df3edca9d76d0efa6b3558302718101ce8))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.28.5 — Nov 28, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Link each schema and operation of the input to where it was generated.
  
  - `@kubb/studio`: with `--allow-read-ast`, the agent sends a code index with each generation: the file, line and column of each generated declaration, the schemas each operation and schema references directly, and where each key sits in a local spec file. Kubb Studio works out which operations use each schema.
  - `@kubb/core`: a parser can set `find(text)`, which finds the names a file declares and where they start. Kubb Studio uses it to place generated code, so any parser can take part.
  - `@kubb/parser-ts`: `parserTs` and `parserTsx` set `find`.
  - `@kubb/adapter-oas`: `locate` finds a pointer that steps through an `allOf` the adapter added, such as the one it makes from `oneOf` next to `properties`, at the key the spec has. ([#4826](https://github.com/kubb-labs/kubb/pull/4826), [`5db84e2`](https://github.com/kubb-labs/kubb/commit/5db84e21853d2a8434d0b586a26449f7b2cd646d))

### @kubb/studio

#### Bug Fixes

- Remove `readDiff` from the agent. Kubb Studio now reads both versions of a file with `readFiles` and builds the diff itself, so the agent no longer needs the `diff` package. ([#4827](https://github.com/kubb-labs/kubb/pull/4827), [`d11d51a`](https://github.com/kubb-labs/kubb/commit/d11d51a53bb08cad65ce82617596ef76c4c43cfc))
- Report an expired or denied `kubb studio` pairing as `KUBB_STUDIO_REFUSED` with a fix, not as an unknown Kubb bug. ([#4824](https://github.com/kubb-labs/kubb/pull/4824), [`82ff2c0`](https://github.com/kubb-labs/kubb/commit/82ff2c0cc9d97a4219476c55b2f6cf91e59314a7))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.28.4 — Nov 28, 2026

### @kubb/studio

#### Bug Fixes

- `kubb studio snapshot` finds the public API from `--url`: the same host with `api.` in front, so `https://kubb.studio` uploads to `https://api.kubb.studio/v1/snapshots` and `https://dev.kubb.studio` to `https://api.dev.kubb.studio/v1/snapshots`. A Studio on `localhost` takes the upload on its own origin. `KUBB_STUDIO_API_URL` and the `/api/snapshots` fallback are gone. ([#4823](https://github.com/kubb-labs/kubb/pull/4823), [`d080b6b`](https://github.com/kubb-labs/kubb/commit/d080b6bb7d1a4152b1388f7ab368d314f9793499))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.28.3 — Nov 27, 2026

### @kubb/cli

#### Bug Fixes

- `kubb studio` prints the agent ID once connected, and `kubb studio status` shows it, so an MCP client can pass it to `kubb_studio_generate` without reading the credentials file. A refused pairing code or a rejected agent token is reported as `KUBB_STUDIO_REFUSED` with what to do next, instead of `KUBB_UNKNOWN` with a stack trace. Without `--url`, `kubb studio` uses the Studio the project paired with. ([#4817](https://github.com/kubb-labs/kubb/pull/4817), [`1f90bcf`](https://github.com/kubb-labs/kubb/commit/1f90bcf6838e04e31eb9b6d5f9d8b4ca1cac60a3))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.28.2 — Nov 27, 2026

### @kubb/cli

#### Bug Fixes

- Pair an agent that an MCP client starts with Kubb Studio, with no person approving it. Set `KUBB_STUDIO_PAIRING_CODE` to the one-time code from the `kubb_studio_connect` MCP tool, and `kubb studio connect` redeems it instead of showing a pairing code. The CLI never logs the code.
  
  ```shell
  KUBB_STUDIO_PAIRING_CODE=kubb_pair_... npx kubb studio connect --allow-write --no-open --url https://kubb.studio
  ```
  
  `@kubb/studio` adds `redeemPairingCode`, `PairingCodeError`, and `renewAgentToken`, which also returns how long the new token lasts. `renewAgentToken` replaces `refreshAgentToken`, which is removed: call `renewAgentToken(options)` and read `.token` from the result. A token with an expiry refreshes at 70 to 85 percent of its lifetime instead of once a day. ([#4815](https://github.com/kubb-labs/kubb/pull/4815), [`b594cea`](https://github.com/kubb-labs/kubb/commit/b594cea808bd375da0973e336586899544956317))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.28.1 — Nov 27, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Keep every `pattern` of an `allOf`, so the value must match all of them. ([#4813](https://github.com/kubb-labs/kubb/pull/4813), [`bcb6a29`](https://github.com/kubb-labs/kubb/commit/bcb6a29b365bb53d6950e5317698a46dd9fc60ee))
  
  ```diff
  - value: z.string().regex(/^[a-z]*$/)
  + value: z.string().regex(/^[a-z]*$/).regex(/^[^q]*$/)
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@kubb-bot](https://github.com/kubb-bot)

## v5.28.0 — Nov 26, 2026

### @kubb/cli

#### Bug Fixes

- Restructure the end of every `kubb` run like `oxlint` and `pnpm`: the details first, then one verdict line, then `Finished in`.
  
  - `kubb generate` ends with a verdict such as `✓ Generated 18 files · 54 unchanged (12 via kubb-lock.json)`, the kinds of change (`14 added · 3 modified · 1 deleted · +312 −47`), and `Finished in 466ms · ./src/gen · 4 plugins`. The `Plugins`, `Issues`, `Output`, and `File changes` rows are gone.
  - `--check` lists each out-of-date file once. With `--diff`, the file's hunks follow its row, without the `=====`, `---`, and `+++` lines. The verdict reads `✗ 3 files out of date · 70 up to date (68 via kubb-lock.json)`, then one line on what to run next.
  - A missing `kubb-lock.json`, or `--no-lockfile`, prints its warning before the verdict and says why formatted files show as out of date.
  - Files that match through `kubb-lock.json` are counted, like the "reused" count of a package manager. The JSON report has the count as `filesFromLockfile` and the lockfile state as `check.lockfile`.
  - A run the lockfile skips prints `kubb-lock.json is up to date, generation is skipped`.
  - `kubb validate`, `add`, `remove`, and `update` print their details first and end with the verdict and `Finished in`.
  - A missing or unknown argument prints the error and a hint to run `--help`, without a stack trace. ([#4811](https://github.com/kubb-labs/kubb/pull/4811), [`d75fd37`](https://github.com/kubb-labs/kubb/commit/d75fd37ffe7ccb101ed72456ad788abba8c355d2))

### @kubb/core

#### Features

- `Parser.inline` can now be a function, `(files) => InlineResult`, so each parser inlines its own files. Setting `inline` to an `InlineLanguage` object still works. That form, `InlineLanguage` and `ast.file.inline` are deprecated and will be removed in v6. ([#4810](https://github.com/kubb-labs/kubb/pull/4810), [`70051fe`](https://github.com/kubb-labs/kubb/commit/70051fe5505ac6a1a301bcce89316bcbf52c3060))

### @kubb/kit

#### Features

- Add `createRenamer()` to `kubb/kit`. It hands out names that do not clash by adding 2, 3 and so on, and tracks which owner holds each name. The resolver's `resolveName` and `Url.toPath` now use it, with the same names as before. ([#4810](https://github.com/kubb-labs/kubb/pull/4810), [`70051fe`](https://github.com/kubb-labs/kubb/commit/70051fe5505ac6a1a301bcce89316bcbf52c3060))

### @kubb/parser-ts

#### Features

- `parserTs` and `parserTsx` inline sources themselves, through the `inline(files)` hook. The hook also carries `replaceIdentifiers` and `wrap`, so an older `@kubb/core` still inlines these files. A type used more than once, and any value that is not a bare name, becomes one local declaration per file instead of repeating it. A type that refers to itself now inlines too. Only free references are renamed, so parameters, locals and `{ petSchema }` keys stay as they are. ([#4810](https://github.com/kubb-labs/kubb/pull/4810), [`70051fe`](https://github.com/kubb-labs/kubb/commit/70051fe5505ac6a1a301bcce89316bcbf52c3060))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.27.1 — Nov 26, 2026

### @kubb/ast

#### Bug Fixes

- An inlined import that clashes with a name in the importing file now gets an alias, such as `Options as Options2`, instead of declaring `Options` twice. ([#4807](https://github.com/kubb-labs/kubb/pull/4807), [`834e204`](https://github.com/kubb-labs/kubb/commit/834e20443acf795bf445b8753c2382a534886020))

### @kubb/mcp

#### Bug Fixes

- Add `kubb_diff`, `kubb_add`, `kubb_update`, `kubb_remove`, and `kubb_list` tools to the MCP server, so an AI client can run every `kubb` command except `studio`.
  
  - `kubb_diff` runs `kubb generate --diff` and returns a unified diff for each out-of-date file, without writing files.
  - `kubb_add`, `kubb_update`, `kubb_remove`, and `kubb_list` manage extensions from the Kubb registry. `kubb_add`, `kubb_update`, and `kubb_remove` pass `--yes` and accept `dryRun`.
  
  The new tools run the project's own `kubb` CLI, or the one that started the server when the project has none. ([#4804](https://github.com/kubb-labs/kubb/pull/4804), [`b61bada`](https://github.com/kubb-labs/kubb/commit/b61bada08db29a04fbb97ded2c2ecd572109a7e9))
- Breaking: every MCP tool now has a `kubb_` prefix, so the names stay unique next to the tools of other MCP servers. `generate`, `validate`, and `init` are now `kubb_generate`, `kubb_validate`, and `kubb_init`. Update any allow list, hook, or prompt that names a tool, such as `mcp__kubb__generate` in Claude Code, which is now `mcp__kubb__kubb_generate`.
  
  Breaking: the parameters have specific names.
  
  | Before | After | Tools |
  | --- | --- | --- |
  | `config` | `configPath` | `kubb_generate`, `kubb_diff`, `kubb_add`, `kubb_remove` |
  | `input` | `inputPath` | `kubb_generate`, `kubb_validate`, `kubb_init` |
  | `output` | `outputPath` | `kubb_generate`, `kubb_init` |
  | `id` | `extensionId` | `kubb_add`, `kubb_remove` |
  | `ids` | `extensionIds` | `kubb_update` |
  
  - Each tool has a title, a description that says when to use it and what it returns, and MCP annotations. `kubb_validate`, `kubb_diff`, and `kubb_list` are read-only, and `kubb_generate`, `kubb_update`, and `kubb_remove` are destructive.
  - `kubb_diff`, `kubb_add`, `kubb_update`, `kubb_remove`, and `kubb_list` return 30,000 characters at most. Longer output is cut and ends with an `[Output cut: ...]` notice.
  - `kubb_generate` refuses a config whose `output.path` is outside the working directory, and `kubb_init` refuses such an `outputPath`, because `output.clean` empties that folder.
  - `kubb_diff` accepts `format: 'summary'`, which returns one line per out-of-date file with its added and removed line counts. ([#4808](https://github.com/kubb-labs/kubb/pull/4808), [`3c4176f`](https://github.com/kubb-labs/kubb/commit/3c4176ff5fbf2dc8ebcac3456d373c7b5ce25de5))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.27.0 — Nov 26, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Apply `enumSuffix` to inline enums on operation parameters and response headers. With `enumSuffix: 'Marker'`, a query parameter `state` on `getPets` now generates `GetPetsStateMarker` instead of `GetPetsState`, the same as an inline enum on a model property. ([#4792](https://github.com/kubb-labs/kubb/pull/4792), [`3dcca10`](https://github.com/kubb-labs/kubb/commit/3dcca10af716c9d9a45e91d59e4ac458109aa243))
- An `enum` with a `format`, such as `int32`, becomes a named enum when the schema has `x-enumNames` or `x-enum-varnames`, the same as an enum without a `format`. `@kubb/plugin-ts` then generates the runtime object with `enum: { type: 'asConst' }`. Before, the names were dropped and the enum generated as a union of its values. A formatted enum without names is unchanged, and so is one whose format prints as `bigint`, `Date`, or `Blob`. An `int64` enum needs `integerType: 'number'`.
  
  With the `@kubb/plugin-ts` defaults, the type of these enums is now named `StatusKey` instead of `Status`. Set `constCasing: 'pascalCase'` and `typeSuffix: ''` to keep `Status`.
  
  Each `x-enumNames` entry also stays with its own value when the enum repeats a value, such as `enum: [1, 1, 2]`. Before, the names shifted by one. An enum without a `type` takes its member type from its values. ([#4793](https://github.com/kubb-labs/kubb/pull/4793), [`1fafdb9`](https://github.com/kubb-labs/kubb/commit/1fafdb903bbc5319f2908be8ca23168c2f74fdcc))
- Use less memory while validating a spec.
  
  The worker thread that validates the spec now keeps a small young-generation heap, so it frees short-lived objects sooner. On a 1.3 MB spec, peak memory of `kubb generate` drops from about 242 MB to 216 MB, and on the pet store spec from about 125 MB to 116 MB. Generation takes the same time. ([#4800](https://github.com/kubb-labs/kubb/pull/4800), [`2827e26`](https://github.com/kubb-labs/kubb/commit/2827e26823008848e579114787e45da53a4efd4e))

### @kubb/cli

#### Features

- Add `kubb-lock.json`, and make `kubb generate --check` compare against it.
  
  `kubb generate` now writes `kubb-lock.json` to `root`. For every generated file it records a hash of the code Kubb wrote and a hash of the file after `output.format`, `output.lint`, and `output.postGenerate`. Commit it with the generated files.
  
  `--check` no longer generates into a temporary folder or runs the formatter and linter. It generates in memory and uses `kubb-lock.json` to recognize formatted output. This fixes `--check` exiting with 2 when an ignore rule skipped the temporary folder, such as `ignorePatterns` in `.oxlintrc.json`. `--dry-run` reads `kubb-lock.json` too, so it works on a fresh checkout.
  
  `kubb generate` skips the build when the config, the spec, the installed package versions, and the generated files all match `kubb-lock.json`. Pass the new `--force` flag to generate, format, and lint anyway.
  
  In `@kubb/core`, `Kubb.isUpToDate(config)` exposes the same check and `generate()` accepts `force`. The `Lockfile` class and its `createLockfile({ storage, root })` helper replace `createOutputManifest` and the `OutputManifest` type. ([#4791](https://github.com/kubb-labs/kubb/pull/4791), [`fe9cfe5`](https://github.com/kubb-labs/kubb/commit/fe9cfe5f9a2042396d071ac807b1ed1a8ee4cf55))
- Add `kubb generate --no-lockfile`, which generates without reading or writing `kubb-lock.json`.
  
  ```shell
  kubb generate --no-lockfile
  ```
  
  Every run then generates, formats, and lints, and an existing `kubb-lock.json` stays as it is. `--check` and `--dry-run` accept the flag too, and compare each file with the generated text alone.
  
  In `@kubb/core`, `generate()` and `Kubb.generate()` accept `lockfile: false`. ([#4802](https://github.com/kubb-labs/kubb/pull/4802), [`08e67d2`](https://github.com/kubb-labs/kubb/commit/08e67d2b16efb356100181ebed6407fa96379c24))

### @kubb/core

#### Features

- Rename public types and classes to shorter names. The old names still work and are deprecated until v6.
  
  | Package | Deprecated | Use instead |
  | --- | --- | --- |
  | `@kubb/core`, `kubb` | `CreateKubbOptions` | `KubbOptions` |
  | `@kubb/core` | `KubbDriver` | `Driver` |
  | `@kubb/core`, `@kubb/kit` | `Exclude`, `Include` | `Filter` |
  | `@kubb/kit` | `GeneratorContext` | `TemplateContext` |
  | `@kubb/renderer-jsx` | `JSDoc` | `JSDocNode` from `@kubb/ast` |
  | `unplugin-kubb` | `Options` | `UnpluginKubbOptions` |
  
  `KubbDriver` is the same class as `Driver`, so `instanceof KubbDriver` keeps working.
  
  New exports:
  
  - `@kubb/core` exports the `DiagnosticError` class and the `AdapterParseOptions`, `AdapterValidateOptions`, `SourceRange`, `LockfileOptions` and `FileChanges` types.
  - `@kubb/ast` exports the `CreateSchemaInput` type.
  - `@kubb/kit` exports the `Filter` type.
  - `@kubb/renderer-jsx` exports the `JsxRenderer` type. ([#4801](https://github.com/kubb-labs/kubb/pull/4801), [`d15a85a`](https://github.com/kubb-labs/kubb/commit/d15a85afcdcd93dad0da7e9f773e582f47fc1b41))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.26.0 — Nov 25, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Upgrade `@readme/openapi-parser` to 11 in `@kubb/adapter-oas` and `capnweb` to 0.13 in `@kubb/studio`. ([#4783](https://github.com/kubb-labs/kubb/pull/4783), [`78ce02e`](https://github.com/kubb-labs/kubb/commit/78ce02e14d10dcbd433791f84f1a467aab3fe194))

### @kubb/cli

#### Features

- Add `kubb generate --check`, which exits with 1 when the generated files on disk are out of date, and `--diff`, which also prints what would change.
  
  `--check` generates into a temporary folder, runs `output.format` and `output.lint` there, and compares the result with `output.path` without writing to it. It does not depend on the cache in `node_modules/.cache/kubb`, so it works on a fresh CI checkout. Under `--check`, a failed run exits with 2.
  
  The JSON reporter adds `check`, with `changed` and a `files` array of `{ path, status, linesAdded, linesRemoved }` per out-of-date file. `Kubb.generate()` in `@kubb/core` accepts `processOutput`. ([#4787](https://github.com/kubb-labs/kubb/pull/4787), [`ca33548`](https://github.com/kubb-labs/kubb/commit/ca33548bdc18d8d3a31bc942c81dccbab3ae78fa))

### @kubb/kit

#### Bug Fixes

- Follow schema references for `schemaName` entries in `include`, `exclude`, and `override`. ([#4788](https://github.com/kubb-labs/kubb/pull/4788), [`0007dde`](https://github.com/kubb-labs/kubb/commit/0007ddefd2da5f78a600a74024609fa87151f85c))
  
  - `include` also generates the schemas the matched schemas reference.
  - `exclude` also drops the schemas only the excluded schemas reference.
  - `override` also applies to the schemas the matched schemas reference.
  
  ```diff
    include: [
      { type: 'schemaName', pattern: '^Pet$' },
  -   { type: 'schemaName', pattern: '^Store$' }, // Pet references Store
    ],
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.25.1 — Nov 24, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Guard specs that a sandboxed host does not trust, and requests that would hang the loader.
  
  - On a Kubb Studio agent, a `$ref` URL on a host that is not public, such as `localhost`, a private network address, or `169.254.169.254`, is refused before Kubb requests it, and a `$ref` URL that redirects fails. Kubb resolves the host again when it connects, so a host that changes its DNS answer in between can still reach a private address. `kubb studio --allow-file-refs` lifts this limit, and `kubb generate` is unchanged.
  - A request for a URL input or a `$ref` URL stops after 30 seconds, and so does the host check before it, and canceling a build now stops its requests.
  - An error while converting a referenced schema is thrown instead of turning the schema into an empty ref. ([#4766](https://github.com/kubb-labs/kubb/pull/4766), [`7f01453`](https://github.com/kubb-labs/kubb/commit/7f0145385aa981f8667173e5c97149aceae98d0a))
- Read deprecated source flags the same way everywhere, and keep generated names apart.
  
  - `@kubb/adapter-oas`: an operation whose `operationId` is already taken, declared or generated from the path, gets a `_2`, `_3`, … suffix and a `KUBB_DUPLICATE_OPERATION_ID` warning. Ids that give the same generated name, such as `get-pets` and `getPets`, count as taken, and a suffix never takes an id another operation declares. Before, `/a-b` and `/a/b` both became `get_a-b` and overwrote each other. In a 2.0 or 3.0 document, a sibling `enum` on a union adds `null` only when the schema or one of its members, including a `$ref` member, is nullable.
  - `@kubb/ast`: `ast.file.isExported(source)` reads `export`, then the deprecated `isIndexable` and `isExportable`. `combineSources` uses it, so a source marked `isIndexable` dedupes against the same source marked `export`.
  - `@kubb/core`: add the `KUBB_DUPLICATE_OPERATION_ID` diagnostic code.
  - `@kubb/parser-ts`: a namespace alias that starts with a digit gets a `_` prefix and keeps the digit, so `1pets` prints as `_1pets` instead of `_pets`.
  - `@kubb/plugin-barrel`: a source marked only with the deprecated `isExportable` is listed in barrels, like one marked `export`.
  - `@kubb/renderer-jsx`: `Code` and `File.Source` leave `isTypeOnly` unset when it is not given, so a `Type` child makes the source type-only. `File.Source` reads `isExportable` as `export`. ([#4771](https://github.com/kubb-labs/kubb/pull/4771), [`49ea965`](https://github.com/kubb-labs/kubb/commit/49ea965960aeab9c74a3b39763b5bab88fd7b289))
- Fix `$ref` lookups, a cached spec, and how warnings and errors surface.
  
  - `@kubb/adapter-oas`: A `$ref` with a malformed `%` escape, such as `#/components/schemas/100%`, or one that names an inherited property, such as `constructor`, now reports `KUBB_REF_NOT_FOUND`. Before, the first crashed the parse and the second resolved to a JavaScript function. `validate()` takes `fileRefs`, as `parse()` does. A cached parse also restores `adapter.document`, not only `adapter.sources`.
  - `@kubb/core`: When one file fails to write, Kubb starts no further file. The shared-file mismatch warning is now `KUBB_SHARED_FILE_MISMATCH`, so it shows in `diagnostics` and `diagnostics.ignore` can hide it. When `output.format`, `output.lint`, or `output.postGenerate` is set but the storage is not named `fs`, Kubb warns with `KUBB_OUTPUT_PASSES_SKIPPED` instead of skipping them silently.
  - `@kubb/mcp`: The `validate` tool lets a `$ref` read local files only inside the working directory, and fetch URLs only on public hosts.
  - `@kubb/cli`: `kubb init` and `kubb studio` print the full diagnostic of a failure, including its fix, instead of the message alone. ([#4774](https://github.com/kubb-labs/kubb/pull/4774), [`84fdb1f`](https://github.com/kubb-labs/kubb/commit/84fdb1f8df9005b3a91080986763954d84129b1b))

### @kubb/ast

#### Bug Fixes

- Use the new `names` when an import or export node is spread into `createImport` or `createExport`, as in `createImport({ ...imp, names })`. Before, the deprecated `name` the spread copied over counted as an override, so the new `names` were dropped. ([#4765](https://github.com/kubb-labs/kubb/pull/4765), [`54e84e8`](https://github.com/kubb-labs/kubb/commit/54e84e8966799a14fc9b4571fc3d4b513b0b475f))

### @kubb/cli

#### Bug Fixes

- Send only the shape of each plugin's options in telemetry. Booleans, numbers and enum-like strings such as `asConst` keep their value, and every other value is sent as its type name, so path, URL, banner and secret values in plugin options no longer leave the machine. Object keys are still sent as written. ([#4764](https://github.com/kubb-labs/kubb/pull/4764), [`a699505`](https://github.com/kubb-labs/kubb/commit/a699505ffef55c2bab9fc2001f2db9578bd0460f))
- Escape the input and output paths that `kubb init` and the MCP `init` tool write into `kubb.config.ts`. A path with a `'` no longer breaks the file or injects code, and a Windows path such as `C:\new\gen` keeps its backslashes. ([#4762](https://github.com/kubb-labs/kubb/pull/4762), [`fdbe62e`](https://github.com/kubb-labs/kubb/commit/fdbe62e468f1ad1c788cc9891c7012b24d82cc16))
- Keep secrets and stacks out of logs and Studio, and check paths more carefully.
  
  - `@kubb/cli`: The background Studio worker now redacts a token from a later refresh and the agent key in its log. `KUBB_REGISTRY` must be an `https://` URL, or an `http://` URL on `localhost`, `127.0.0.1` or `[::1]`. `--log-level verbose` sends error stacks to Studio.
  - `@kubb/studio`: Generation events no longer send error stacks to Studio unless `connectAgent` gets `debug: true`. An output folder whose name starts with two dots, such as `..cache`, now counts as inside the project.
  - `@kubb/core`: A generated file outside `output.path` and `shared.path` reports the `KUBB_OUTSIDE_OUTPUT` warning. Kubb still writes the file.
  - `@kubb/parser-ts`: `parserTsx` now has a `version` and `compatibility`, so Kubb checks that it supports the running Kubb version.
  - `@kubb/ast`: Adds `ast.file.getRelativePath`, the relative import specifier that `@kubb/parser-ts` now also uses.
  - `@kubb/plugin-barrel`: A folder named like `..cache` inside the output no longer fails with `KUBB_PATH_TRAVERSAL`. ([#4778](https://github.com/kubb-labs/kubb/pull/4778), [`6885b7c`](https://github.com/kubb-labs/kubb/commit/6885b7c5a47f0e877bed765524722f8808f3198b))
- The background Studio worker also redacts the agent's private key when a log line prints it inside an object, where its newlines appear escaped. A rejected `KUBB_REGISTRY` URL is printed without its username and password. ([#4779](https://github.com/kubb-labs/kubb/pull/4779), [`105e158`](https://github.com/kubb-labs/kubb/commit/105e158389be900e64c39279b4d847378395dc56))

### @kubb/core

#### Bug Fixes

- Fix error reporting and listener leaks in the build, and limit what an AI client and a server URL can reach.
  
  - The MCP `generate` tool refuses an `output` path outside the working directory, and an `input` path outside it unless the input is an `http:` or `https:` URL. The check follows symlinks and resolves paths from the config's `root`, as generation does. Before, a client could make `output.clean` empty a folder elsewhere on the machine.
  - A plugin that reports two different warnings without a location now shows both. Before, only the first one survived.
  - An error thrown in a plugin's `kubb:build:start`, `kubb:plugins:end`, `kubb:build:end` or `kubb:plugin:end` hook names that plugin and counts it as failed, instead of reporting `KUBB_UNKNOWN`.
  - An invalid `input` no longer leaves plugin listeners behind. Before, the next config in a `defineConfig([...])` array also ran the previous config's hooks.
  - Calling `kubb.setup()` before `kubb.generate()` no longer runs each plugin hook twice.
  - Opening a link in the browser accepts only `http:` and `https:` URLs and local report paths. On Windows it no longer goes through `cmd`, so a `&` in a URL cannot start another command. ([#4768](https://github.com/kubb-labs/kubb/pull/4768), [`bf33929`](https://github.com/kubb-labs/kubb/commit/bf339291f4eb598728dc881e29a57a0d91937b00))

### @kubb/kit

#### Bug Fixes

- Fix the operation file suffix for plugins whose groups differ only by `group.name`, and give every deprecation the same removal target.
  
  - `@kubb/kit`: an operation file checks the schema files of its own `output` and `group`, so a `group.name` that differs from an earlier call no longer reuses that call's schema paths.
  - `@kubb/core`: every `@deprecated` note now says "Removed in Kubb v6." The [deprecations page](https://kubb.dev/docs/5.x/reference/deprecations) lists them with their replacements.
  - `@kubb/parser-ts`: the `TsNode` deprecation now says "Removed in Kubb v6." ([#4776](https://github.com/kubb-labs/kubb/pull/4776), [`9c6bcdc`](https://github.com/kubb-labs/kubb/commit/9c6bcdc740b1ed4ff8c3d61c8602139d3fb3068d))
- Mark deprecated kit names, and harden how a Studio agent saves the config and talks to Studio.
  
  - `@kubb/kit`: `kubb.addGenerator` and `kubb.setMacros` on the setup context are marked `@deprecated`, so editors strike them through. `TemplateContext` is now the main type, and `GeneratorContext` is a deprecated alias of it.
  - `@kubb/parser-md`: `@kubb/core` and `@kubb/ast` are peer dependencies, as in `@kubb/parser-ts`, so a project no longer installs a second copy of `@kubb/core`.
  - `@kubb/studio`: A Studio agent resolves plugins, adapters, and parsers from the project root, where it finds the extensions, instead of the working directory. Saving the config writes a pasted spec before the config, and a spec that fails to write fails only its own edit, so the config never points at a missing file. The Studio user's name in the agent log has escape sequences removed and is capped at 64 characters. Pairing and token refresh requests no longer follow a redirect. ([#4775](https://github.com/kubb-labs/kubb/pull/4775), [`b8b2f21`](https://github.com/kubb-labs/kubb/commit/b8b2f217c050b584fb444076e75806370de899dd))

### @kubb/studio

#### Bug Fixes

- The Studio agent now closes a socket when Kubb Studio does not call `connect()` within 30 seconds of the socket opening, and then reconnects. A `connect()` that fails, for example on a config that does not load, also closes the socket once those 30 seconds have passed. Before, a socket that opened but never finished the handshake waited forever. ([#4777](https://github.com/kubb-labs/kubb/pull/4777), [`ddd66f5`](https://github.com/kubb-labs/kubb/commit/ddd66f5da25cea14587bceb99d34960242b1958d))
- Harden what a Kubb Studio agent accepts from Studio.
  
  - A generation keeps the sandbox or managed mode it started with, so a `connect()` from Studio during the run can no longer switch off the public-only fetch or widen what the run reads.
  - A generation with a missing or non-string job id is refused before any work, instead of writing output and failing at the end.
  - The config Studio sends is checked first: `plugins` and `parsers` must be lists of named entries, `adapter` an object, and `input` a string. Plugin options from Studio lose keys such as `__proto__` at every depth, including for a plugin only Studio names.
  - A managed agent refuses a `url` input that is not `http:` or `https:`, such as `C:\spec.yaml`, which the adapter would read from disk.
  - Two generations that overlap in one process no longer leave the public-only `fetch` installed after both finish. ([#4770](https://github.com/kubb-labs/kubb/pull/4770), [`6bae42c`](https://github.com/kubb-labs/kubb/commit/6bae42c28af82c39404982d50da9fd07c5f118bc))
- When Studio connects again during a generation, the reply and later commands now use the new mode. Only the running generation keeps the mode it started with. ([#4771](https://github.com/kubb-labs/kubb/pull/4771), [`49ea965`](https://github.com/kubb-labs/kubb/commit/49ea965960aeab9c74a3b39763b5bab88fd7b289))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.25.0 — Nov 24, 2026

### @kubb/core

#### Features

- Add `diagnostics.ignore` to the config, to hide warning and info diagnostics by code. Errors are never hidden. ([#4759](https://github.com/kubb-labs/kubb/pull/4759), [`e6a8df1`](https://github.com/kubb-labs/kubb/commit/e6a8df1276f79eebb0d09ad1e7b436a55a2b5098))
  
  ```ts
  export default defineConfig({
    diagnostics: { ignore: ['KUBB_UNSUPPORTED_FORMAT'] },
  })
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.24.1 — Nov 24, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Apply an `enum` next to a nullable `type` or a `oneOf`/`anyOf` in OpenAPI 3.1 documents, so the generated type only allows the listed values.
  
  - `type: ['string', 'null']` with an `enum` that leaves out `null` is no longer nullable.
  - A `oneOf` or `anyOf` with a sibling `enum` becomes an intersection with that enum, so `(Color | null) & ('red' | 'green')` replaces `Color | null`.
  - Swagger 2.0 and OpenAPI 3.0 documents keep allowing `null` for `nullable: true`, even when the `enum` does not list it. ([#4758](https://github.com/kubb-labs/kubb/pull/4758), [`85775b0`](https://github.com/kubb-labs/kubb/commit/85775b0aeb0e0bb64fc7ff16eac84db6f1a85257))
- Apply a scalar sibling `type` and `format` to `oneOf` and `anyOf` members that have no `type` of their own. `type: integer` with `anyOf: [{ minimum: 10 }, { maximum: 0 }]` now gives integer members, and `type: string, format: binary` with `contentMediaType` members now gives `Blob` members. ([#4757](https://github.com/kubb-labs/kubb/pull/4757), [`895e9fd`](https://github.com/kubb-labs/kubb/commit/895e9fd59925a38bfd58b98ee401dcb291dbca1e))

### @kubb/cli

#### Bug Fixes

- `kubb generate` now adds the diagnostics a run collects to its anonymous telemetry. Each problem sends only its code, severity, plugin, and a count. The message is never sent, so no file paths or schema names leave your machine. ([#4754](https://github.com/kubb-labs/kubb/pull/4754), [`09fea9d`](https://github.com/kubb-labs/kubb/commit/09fea9d301a69d0449a97086ace5c4f4714a83b7))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.24.0 — Nov 23, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Update `@scalar/openapi-upgrader` to 0.5.1. ([#4751](https://github.com/kubb-labs/kubb/pull/4751), [`652ba89`](https://github.com/kubb-labs/kubb/commit/652ba89682a8d8e9ea943bbf3bc6748d82921d35))

### @kubb/ast

#### Features

- Add `OperationsNode`, a node that holds a list of operations: `kind: 'Operations'` and `operations`. Build one with `ast.factory.createOperations({ operations })`, and match it with `ast.node.kinds.operations`. A walk over it visits each operation.
  
  A template with `kind: 'Operations'` now gets an `OperationsNode` instead of `Array<OperationNode>`. Read `node.operations` where the template read the array. Every template kind is now a node kind, so `kind: ast.node.kinds.operations` works too. A generator's `operations()` method still gets the array. ([#4748](https://github.com/kubb-labs/kubb/pull/4748), [`ab3dcc4`](https://github.com/kubb-labs/kubb/commit/ab3dcc4a7a7aa7d4f730b11d4233e08f3e4031c8))

#### Bug Fixes

- Add `serverIndex` to `InputMeta`. `adapterOas` sets it to the configured `server.index`, so a plugin can pick an operation's or a path's own server without reading the adapter's options. ([#4749](https://github.com/kubb-labs/kubb/pull/4749), [`41f2997`](https://github.com/kubb-labs/kubb/commit/41f29973cd9bc41cd1d7cb30a6f0421d6c677944))

### @kubb/kit

#### Bug Fixes

- The READMEs describe templates instead of generators. The `@kubb/kit` example registers a `defineTemplate` with `addTemplate`. ([#4746](https://github.com/kubb-labs/kubb/pull/4746), [`005d15b`](https://github.com/kubb-labs/kubb/commit/005d15be1837b5f00dbc51c0fa21cfc2137a9427))
- Build imports with `names` instead of the deprecated `name`. `ctx.from`, `from()` and `resolver.imports()` return `ImportNode`s with `names`, and `<Schema>` passes the printer's imports to `File.Import` as `names`. The deprecated fields are still set, so code that reads `name` keeps working, and the generated output does not change. ([#4744](https://github.com/kubb-labs/kubb/pull/4744), [`53f32e7`](https://github.com/kubb-labs/kubb/commit/53f32e798475fcdfe7f48cdec96fd689426de872))

### @kubb/renderer-jsx

#### Bug Fixes

- `Type` accepts a name that starts with a lowercase letter, such as `pet_owner` from a resolver that keeps the spec's schema keys. It threw `Name should start with a capital letter` before. ([#4752](https://github.com/kubb-labs/kubb/pull/4752), [`58cafe5`](https://github.com/kubb-labs/kubb/commit/58cafe5833119f7d49d74119c79f8c346b03a785))

### kubb

#### Bug Fixes

- Publish internal `@kubb/*` dependencies with exact versions, so every package from one release resolves to that release. A lockfile refresh no longer mixes `kubb@5.20.1` with a newer `@kubb/core` or `@kubb/ast` and fails with `KUBB_ADAPTER_FAILED`. Releases before this one keep their `^` ranges and can still mix versions, so upgrade, or keep a lockfile where every `@kubb/*` package comes from one release.
  
  `@kubb/kit`, `@kubb/parser-ts` and `@kubb/renderer-jsx` now list `@kubb/core` and `@kubb/ast` as peer dependencies with `^` and their own version, such as `^5.24.0`. A plugin that pulls in a newer one of these reuses the project's `@kubb/core` and `@kubb/ast` instead of installing a second copy. When the project's copy is older than that release, pnpm reports an unmet peer and npm fails with `ERESOLVE`, instead of the plugin crashing at runtime on an API the older core lacks. `kubb` installs `@kubb/ast` with the same exact version as `@kubb/core`. ([#4753](https://github.com/kubb-labs/kubb/pull/4753), [`6f7b031`](https://github.com/kubb-labs/kubb/commit/6f7b03173ae57b580f851771eba60cc73fff7e7c))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.23.5 — Nov 23, 2026

### @kubb/core

#### Bug Fixes

- Write a single `FileNode` that a generator returns, so an AST generator no longer has to wrap one file in a list. ([#4737](https://github.com/kubb-labs/kubb/pull/4737), [`043a34c`](https://github.com/kubb-labs/kubb/commit/043a34cc628ee732877334ead87169f06541008f))
  
  ```diff
   schema(node, ctx) {
  -  return [ast.factory.createFile({ ...ctx.file(node), sources })]
  +  return ast.factory.createFile({ ...ctx.file(node), sources })
   },
  ```

### @kubb/kit

#### Bug Fixes

- Accept several macros in one `addMacro(...macros)` call, and deprecate `setMacros`. A plugin passes its own `macros` option to `addMacro`. ([#4742](https://github.com/kubb-labs/kubb/pull/4742), [`4a48bc3`](https://github.com/kubb-labs/kubb/commit/4a48bc31d6ddd36e2f3c8380d101b01bf394264b))
  
  ```diff
   setup(options) {
  -  setMacros([...defaultMacros, ...(options.macros ?? [])])
  +  addMacro(...defaultMacros, ...(options.macros ?? []))
     return options
   },
  ```
- Render JSX with `jsxRenderer` when a generator sets no `renderer`, so JSX generators no longer need the `renderer` line. ([#4736](https://github.com/kubb-labs/kubb/pull/4736), [`c204780`](https://github.com/kubb-labs/kubb/commit/c204780a26cadfbac3946d938c87498e12ee5897))
  
  - Keeps an explicit `renderer`, and `renderer: null` still skips rendering.
  - Warns when a generator returns something no renderer can write. Before, it wrote nothing without a word.
  
  ```diff
   defineGenerator({
     name: 'zod',
  -  renderer: jsxRenderer,
     schema(node, ctx) { … },
   })
  ```
- Add `defineTemplate` and `addTemplate`, so a plugin writes its files with one plain value per node kind: `'Schema'`, `'Operation'` or `'Operations'`. ([#4741](https://github.com/kubb-labs/kubb/pull/4741), [`27e15cb`](https://github.com/kubb-labs/kubb/commit/27e15cb024632bbff624e88825cb7a046971a408))
  
  - Types the node `render` gets from `kind`, and renders JSX with `jsxRenderer` unless `addTemplate(template, { renderer })` names another.
  - Deprecates `defineGenerator`, `addGenerator` and the `Generator` type. Kit runs each generator as one template per method, so existing generators keep working.
  
  ```diff
  -addGenerator(defineGenerator({ name: 'zod', schema(node, ctx) { … } }))
  +addTemplate(defineTemplate({ kind: 'Schema', render(node, ctx) { … } }))
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.23.4 — Nov 22, 2026

### @kubb/ast

#### Bug Fixes

- Describe imports and exports with language-agnostic `names`, each a type or a value through its `space`. ([#4732](https://github.com/kubb-labs/kubb/pull/4732), [`b2b1507`](https://github.com/kubb-labs/kubb/commit/b2b15078a4876ea3d81265efcdca17e3e4a6ca59))
  
  - Deprecates `name`, `isTypeOnly`, `isNameSpace` and `asAlias` until v6. They still print the same output.
  
  ```diff
  - <File.Import name={['Pet']} path="./models" isTypeOnly />
  + <File.Import names={[{ name: 'Pet', space: 'type' }]} path="./models" />
  ```
- Keep vendor extensions (`x-*` keys) as `extensions` on schema, parameter, request body, response and content nodes, and a binary schema's `contentMediaType` and `contentEncoding` on its `blob` node as `content`.
  
  - Adds `BlobSchemaNode` for `blob` nodes. `ScalarSchemaType` still includes `blob`, but `ScalarSchemaNode` no longer does: type a blob node as `BlobSchemaNode` instead. ([#4734](https://github.com/kubb-labs/kubb/pull/4734), [`f2843c7`](https://github.com/kubb-labs/kubb/commit/f2843c7af4d0cb582c6e4e66883761228094a8a0))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.23.3 — Nov 22, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Convert schema and operation names through the one cache in `@kubb/core`, so a name is converted once per run instead of once per package. ([#4726](https://github.com/kubb-labs/kubb/pull/4726), [`89b969d`](https://github.com/kubb-labs/kubb/commit/89b969d0b62954e1e094f6438177b3718ff8dc02))

### @kubb/ast

#### Bug Fixes

- Speed up import merging on large specs by caching each import's relative path, with no change to the generated output. ([#4729](https://github.com/kubb-labs/kubb/pull/4729), [`c114090`](https://github.com/kubb-labs/kubb/commit/c114090f22ca9d3f55d5189b753e4e6daa4d618b))
- `SourceNode` takes the same props as `Code` and `Function`: `export` and `default`. Barrels list every source with `export`, except a `default` one. `Code` also takes `default`. `isExportable` and `isIndexable` are deprecated, and barrels still read `isIndexable` until Kubb v6. ([#4725](https://github.com/kubb-labs/kubb/pull/4725), [`8a2b2e4`](https://github.com/kubb-labs/kubb/commit/8a2b2e4ce7e8b35299f3d270ee4ceca6a333d49f))
  
  ```diff
  - createSource({ name: 'Pet', isExportable: true, isIndexable: true, nodes })
  + createSource({ name: 'Pet', export: true, nodes })
  ```
- `inline` moves to the file. `<File inline>` marks a file that is never written, and each file that imports from it gets the body of each `Const` or `Type` it imports. A `Function`, or printed `Code` text, has no such body, so importing one reports a problem. Only the deprecated `<Function inline>` still supplies its stored body. `inline` on `Const`, `Type` and `Function`, and `SourceNode.inline`, are deprecated until Kubb v6. ([#4728](https://github.com/kubb-labs/kubb/pull/4728), [`2156bab`](https://github.com/kubb-labs/kubb/commit/2156bab653c9f56a67006f0c937abbf959db937b))
  
  ```diff
  - <File baseName="AddPet.ts" path={path}>
  -   <Type export name="AddPetStatus200" inline>{'Pet'}</Type>
  - </File>
  + <File baseName="AddPet.ts" path={path} inline>
  +   <Type export name="AddPetStatus200">{'Pet'}</Type>
  + </File>
  ```
- `Type` and `TypeNode` take `syntax: 'interface'`, which prints `interface Name { … }` in place of `type Name = …`. ([#4725](https://github.com/kubb-labs/kubb/pull/4725), [`8a2b2e4`](https://github.com/kubb-labs/kubb/commit/8a2b2e4ce7e8b35299f3d270ee4ceca6a333d49f))
  
  ```tsx
  <Type export name="Pet" syntax="interface">{'{ id: number }'}</Type>
  // export interface Pet { id: number }
  ```

### @kubb/cli

#### Bug Fixes

- Use `yuku` 0.28 instead of the deprecated `yuku-parser` and `yuku-codegen`. Parsing is about twice as fast. ([#4731](https://github.com/kubb-labs/kubb/pull/4731), [`222a7b5`](https://github.com/kubb-labs/kubb/commit/222a7b5f642df2a4d7cb4de7624e6cd140ddc0c2))
- Hash the previous output for the "File changes" summary in about half the time. ([#4726](https://github.com/kubb-labs/kubb/pull/4726), [`89b969d`](https://github.com/kubb-labs/kubb/commit/89b969d0b62954e1e094f6438177b3718ff8dc02))

### @kubb/core

#### Bug Fixes

- Add `ctx.getFile(path)` to the plugin context, which returns a file as the build holds it now, such as one an earlier plugin wrote. Use it in place of `ctx.driver.fileManager.files`. ([#4725](https://github.com/kubb-labs/kubb/pull/4725), [`8a2b2e4`](https://github.com/kubb-labs/kubb/commit/8a2b2e4ce7e8b35299f3d270ee4ceca6a333d49f))

### @kubb/renderer-jsx

#### Bug Fixes

- Add `Code` and `Raw`, for the source blocks that `Const`, `Type` and `Function` cannot express. `File.Source` is deprecated in their favor.
  
  - `Code` is a printed declaration in any language, with `name`, `export` and `default`. `export` lists it in barrels. A TypeScript type goes in `Type`, which now takes `syntax: 'interface'` too.
  - `Origin` sets the input location of the sources inside it, for code that comes from a different part of the input than the node being generated.
  - `Raw` is text that declares nothing, such as `faker.seed(1)`, JSON or markdown. Its optional `name` only dedupes it.
  
  ```diff
  - <File.Source name="Pet" isExportable isIndexable isTypeOnly>{printed}</File.Source>
  + <Type export name="Pet">{printedBody}</Type>
  ```
  
  The `kubb-source` host element is replaced by `kubb-code` for `Code` and `File.Source`, and `kubb-raw` for `Raw` and the markdown components. `kubb-origin` carries the pointer that `Origin` and `File.Source` set. ([#4725](https://github.com/kubb-labs/kubb/pull/4725), [`8a2b2e4`](https://github.com/kubb-labs/kubb/commit/8a2b2e4ce7e8b35299f3d270ee4ceca6a333d49f))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.23.2 — Nov 22, 2026

### @kubb/ast

#### Bug Fixes

- Printer handlers and the root `print` override get their context as the second argument, so they can be arrow functions.
  
  - `this` and the second argument are the same object, such as `array: (node, ctx) => ctx!.transform(node.items[0])`.
  - Read typed options from `this.options`. The second argument types `options` as `object`.
  - Macro callbacks get their visitor context as `this`.
  - One-argument handlers keep working. ([#4708](https://github.com/kubb-labs/kubb/pull/4708), [`a36be81`](https://github.com/kubb-labs/kubb/commit/a36be81ef499bfcece17fc3aaa4d7d9260a4b65c))
- Add `setPrinter` to `@kubb/kit`, so a plugin registers its printer in `setup` and generators read it as `ctx.printer`. ([#4701](https://github.com/kubb-labs/kubb/pull/4701), [`eb9c9d9`](https://github.com/kubb-labs/kubb/commit/eb9c9d9cc843e1ddd0c1d5100bebc2d330a346f8))
  
  - Kit builds the printer once per build and once per matching `override`.
  - `printer.with(extra)` returns the printer with `extra` merged over its options.
  - `PluginType` takes the printer type as its fifth parameter.
  
  `printer.print(node)` and `printer.transform(node)` no longer take options:
  
  ```diff
  - printer.print(node, { optionalType })
  + printer.with({ optionalType }).print(node)
  ```

### @kubb/core

#### Bug Fixes

- `PluginType` from `@kubb/core` takes only the name, options and resolved options. Import it from `@kubb/kit` to also pass the resolver and printer. ([#4713](https://github.com/kubb-labs/kubb/pull/4713), [`263c90f`](https://github.com/kubb-labs/kubb/commit/263c90f326c57856e0fe3b42661a1a1af50d80f9))
  
  ```diff
  - import type { PluginType } from '@kubb/core'
  + import type { PluginType } from '@kubb/kit'
  
    type PluginTs = PluginType<'plugin-ts', Options, ResolvedOptions, ResolverTs>
  ```
- Add `memo.get(key)`, `memo.set(key, value)` and `memo.has(key)`, so a stored value can be read or replaced.
  
  - The setup context gains `plugin`, so `useKubb().plugin.name` works in `setup`. ([#4696](https://github.com/kubb-labs/kubb/pull/4696), [`266052e`](https://github.com/kubb-labs/kubb/commit/266052edccab9dcf9ac135c7a6d38f75080e74f8))
- Add `withContext(ctx, fn)`, which runs `fn` with `ctx` as its `this`, its argument and the value of `useKubb()`.
  
  - `setup` and `kubb:plugin:setup` run through it, and `defineExtension` types `this` there with no annotation.
  - `useKubb()` and `tryUseKubb()` take the context type as their type argument, such as `useKubb<KubbPluginSetupContext<MyPlugin>>()`.
  - `setOptions()`, `useOptions()` and `injectFile()` report `KUBB_NO_CONTEXT` outside setup. ([#4705](https://github.com/kubb-labs/kubb/pull/4705), [`12c1eaf`](https://github.com/kubb-labs/kubb/commit/12c1eafdae2337eb0be5371e69033e25807248d4))
- Document the `addMacro` order: `pre` macros run first, `post` macros last, and macros with the same `enforce` run in the order they are added. ([#4694](https://github.com/kubb-labs/kubb/pull/4694), [`a30adf0`](https://github.com/kubb-labs/kubb/commit/a30adf081c5cb4462180cf5135649201e61e9058))
- Run every hook in a plugin's `hooks` map with the plugin's visit context, so composables such as `memo()` work in hooks like `kubb:build:start` and `kubb:plugins:end`.
  
  - `this` and `useKubb()` return that context.
  - A hook fired inside another hook keeps the outer hook's context. ([#4706](https://github.com/kubb-labs/kubb/pull/4706), [`c0d6746`](https://github.com/kubb-labs/kubb/commit/c0d6746f73cf09481f6cfb6382cf58e4bf100376))
- Add the plugin visit hooks `kubb:plugin:visit:start`, `kubb:plugin:visit:schema`, `kubb:plugin:visit:operation` and `kubb:plugin:visit:end`, which run for one plugin while Kubb walks the input.
  
  - They never reach the shared hooks bus.
  - The shared-schema data is in the build memo under `kubb:sharedSchemas`. ([#4697](https://github.com/kubb-labs/kubb/pull/4697), [`2d77280`](https://github.com/kubb-labs/kubb/commit/2d77280f351404dbc7e340ef04058b282bb585ad))
- Keep `KubbDriver.getResolver` as a deprecated method until v6, so published plugins that call `ctx.driver.getResolver(name)` keep working. It returns the resolver the plugin set with kit's `setResolver`, and throws `KUBB_MOVED_TO_KIT` when there is none. Use `ctx.getResolver(name)` in a generator, or `getResolver(name)` from `kubb/kit` in any other hook, such as a visit hook. ([#4723](https://github.com/kubb-labs/kubb/pull/4723), [`82583e2`](https://github.com/kubb-labs/kubb/commit/82583e2554ce85b15da6d77f32e5889467a74bd8))
- Move resolvers, generators and macros from `@kubb/core` to `@kubb/kit`. Core now only walks the input through each plugin's visit hooks. ([#4698](https://github.com/kubb-labs/kubb/pull/4698), [`7efaee4`](https://github.com/kubb-labs/kubb/commit/7efaee46524f4fdde945ee79e6f834aa3a0115e6))
  
  - Moved to `@kubb/kit`: `Resolver`, `createResolver`, `defineResolver`, `toFilePath`, `defineGenerator`, the `addGenerator`, `setResolver`, `addMacro` and `setMacros` composables, and the `Generator`, `GeneratorContext` and resolver types.
  - Removed from core: `ResolverLike`, the `resolver`, `generators` and `macros` fields of `NormalizedPlugin`, `ctx.resolver` and `ctx.getResolver` on visit hooks, and the `renderGenerator*` mocks.
  - The moved functions stay in `@kubb/core` until v6 as stubs that throw `KUBB_MOVED_TO_KIT` with a link to the fix.
  - Kit's composables need a plugin defined with kit's `defineExtension`, and report `KUBB_NO_CONTEXT` otherwise.
  
  To upgrade a plugin, import from `kubb/kit` instead of `@kubb/core`:
  
  ```diff
  - import { createResolver, defineExtension, defineGenerator } from '@kubb/core'
  + import { createResolver, defineExtension, defineGenerator } from 'kubb/kit'
  ```
- Run the plugin visit hooks with the plugin's visit context, so `this`, `ctx` and `useKubb()` are the same object and composables such as `memo()` work there. ([#4707](https://github.com/kubb-labs/kubb/pull/4707), [`7e39af2`](https://github.com/kubb-labs/kubb/commit/7e39af27171f28f40a2753f12d94c15a87073b3f))

### @kubb/kit

#### Bug Fixes

- Add `getResolver(name, memo?)` to `@kubb/kit`, which returns a plugin's resolver from the build memo in any hook.
  
  - Without a stored resolver, it stores and returns the default one for that plugin.
  - `@kubb/plugin-barrel` uses it, so a plugin defined with kit's `defineExtension` gets its own resolver in barrel banners and footers. ([#4698](https://github.com/kubb-labs/kubb/pull/4698), [`7efaee4`](https://github.com/kubb-labs/kubb/commit/7efaee46524f4fdde945ee79e6f834aa3a0115e6))
- Add the `file(node, options?)` composable, also `ctx.file(node)`, which returns the `<File>` props for the file a generator writes.
  
  - Returns `baseName`, `path`, `meta`, and the `banner` and `footer` from the plugin's `output`.
  - Adds an `Operation` suffix when an operation file would land on a schema file of a plugin with a schema generator.
  - Pass `plugin` to get another plugin's file. A missing plugin reports `KUBB_PLUGIN_NOT_FOUND`. ([#4718](https://github.com/kubb-labs/kubb/pull/4718), [`cefe625`](https://github.com/kubb-labs/kubb/commit/cefe625816d4c4fe8310a83c8cf1627b99d27063))
- Add `from`, `provide` and `code`, so a generator imports another plugin's names without looking up its files. ([#4719](https://github.com/kubb-labs/kubb/pull/4719), [`c8a79ae`](https://github.com/kubb-labs/kubb/commit/c8a79ae011d2fb63a76691083572696d21166c59))
  
  - `from(source?)`, also `ctx.from(source)`, wraps a plugin's resolver so each name it returns comes with its import. `from(source).ref(node, name)` imports any other name.
  - `provide(name, factory, { priority })` offers a resolver under a shared name such as `'types'`, typed in `Kubb.ProvideRegistry`. The highest priority wins.
  - `code` is a template tag that returns the text and the imports of the names in it. `code.join(parts, separator)` joins parts.
  - A resolver's `file.name(node)` names the files it writes, and `resolveName({ scope: 'file' })` dedupes them apart from identifiers.
  - `getResolver(name)` is typed by plugin or provided name.
  
  ```tsx
  const types = ctx.from('plugin-ts').resolver
  const source = code`export const petSchema = z.object({}) satisfies z.ZodType<${types.name('Pet')}>`
  ```
- Run generators and the printer factory with the generator context, so composables such as `useConfig()` work in `match`, `schema`, `operation`, `operations` and `setPrinter`.
  
  - `this`, `ctx` and `useKubb()` are the same object. `this` used to be the generator.
  - The `kubb:generate:*` listeners get the generator context as `this`.
  - `addGenerator`, `setResolver`, `addMacro`, `setMacros` and `setPrinter` report `KUBB_NO_CONTEXT` outside `setup` and `kubb:plugin:setup`. ([#4709](https://github.com/kubb-labs/kubb/pull/4709), [`366f604`](https://github.com/kubb-labs/kubb/commit/366f6042552db609bac54f425ac1da424dddc210))
- Add `addGenerator`, `setResolver`, `addMacro`, `setMacros` and `setPrinter` as methods on kit's setup context, next to the composables.
  
  - `setup(options, kubb) { kubb.addGenerator(generator) }` works, with `kubb` typed as `KitSetupContext`.
  - A setup context that already has one of these methods, such as a test mock, keeps its own. ([#4714](https://github.com/kubb-labs/kubb/pull/4714), [`71b2085`](https://github.com/kubb-labs/kubb/commit/71b20858b3219041205b7a29a726538a746b1335))
- Keep `this` in the visit hooks of a plugin defined with kit's `defineExtension`, so `this`, `ctx` and `useKubb()` are the same context, as in a plugin defined with core. ([#4707](https://github.com/kubb-labs/kubb/pull/4707), [`7e39af2`](https://github.com/kubb-labs/kubb/commit/7e39af27171f28f40a2753f12d94c15a87073b3f))
- `@kubb/kit` owns `Resolver`, `createResolver`, `defineResolver`, `toFilePath` and `defineGenerator`, and runs a plugin's generators through the plugin visit hooks.
  
  - Plugins defined with kit's `defineExtension` keep their resolver, generators and macros in the build memo.
  - The generator context gains `ctx.operations` and `ctx.dispatch()`. ([#4698](https://github.com/kubb-labs/kubb/pull/4698), [`7efaee4`](https://github.com/kubb-labs/kubb/commit/7efaee46524f4fdde945ee79e6f834aa3a0115e6))

### @kubb/plugin-barrel

#### Bug Fixes

- Barrel banners and footers read the plugin's resolver from the running `kubb:plugins:end` hook, not from a memo kept since `setup`. ([#4711](https://github.com/kubb-labs/kubb/pull/4711), [`1c33135`](https://github.com/kubb-labs/kubb/commit/1c331354b839c50951b9f798ced521c4b549f272))

### kubb

#### Bug Fixes

- Depend on exact `@kubb/core` and `@kubb/kit` versions, so upgrading `kubb` moves both together. ([#4715](https://github.com/kubb-labs/kubb/pull/4715), [`34cefc4`](https://github.com/kubb-labs/kubb/commit/34cefc4fbfdd3f31120ad4ec3e40d74810d15a0d))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.23.1 — Nov 19, 2026

### @kubb/core

#### Bug Fixes

- Make resolver parts reusable across plugins. `defineResolver` types a partial resolver, `setResolver` accepts a list of parts merged left to right, and `@kubb/kit` exports the shared parts `resolverOperationParams`, `resolverOperationResponse`, and `resolverCasedFile`, plus `operationKey`. `toFilePath` takes an optional `caseLast` for the file name. ([#4688](https://github.com/kubb-labs/kubb/pull/4688), [`a81d67a`](https://github.com/kubb-labs/kubb/commit/a81d67a13d7d03fe4f9243f1c20eaff891be2d05))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.23.0 — Nov 19, 2026

### @kubb/ast

#### Features

- Remove the `ast` helpers that only code-generation plugins use, so `@kubb/ast` keeps the node tree and the helpers Kubb itself needs. This is a breaking change for plugins that call them. ([#4687](https://github.com/kubb-labs/kubb/pull/4687), [`0973abd`](https://github.com/kubb-labs/kubb/commit/0973abdb5e8d6bb8c99e0176936af8d0d27657d8))
  
  - Removes `ast.auth`, `ast.server`, `ast.mediaType.getKind`, `ast.mediaType.isStream`, `ast.schema.getNumberBounds` and `ast.graph.containsCircular`.
  - Removes everything in `ast.http` except `ast.http.isOperation`: `groupParameters`, `getRequestGroups`, `getBaseURL`, `requestBody`, `responses` and `status`.
  - Removes the deprecated `containsCircularRef` export from `@kubb/kit`.
  - Moves the `ParserOptions`, `DateTypeOptions`, `DateTimeTypeValue` and `DateOnlyTypeValue` types from `ast` to `@kubb/adapter-oas`.
  
  To upgrade, copy the helpers your plugin calls into the plugin, or import the option types from `@kubb/adapter-oas`:
  
  ```diff
  - import type { ast } from 'kubb/kit'
  - type DateType = ast.ParserOptions['dateType']
  + import type { ParserOptions } from '@kubb/adapter-oas'
  + type DateType = ParserOptions['dateType']
  ```
- `@kubb/ast` now answers common questions about nodes, so plugins outside the plugins repo can use the same helpers:
  
  - `ast.schema.is(node, kind, { follow })` checks whether a schema is `binary`, `string`, `text`, `scalar`, `const`, `enumLike`, or `untyped`. With `follow: ['ref', 'array']`, it also looks through refs and array items.
  - `ast.schema.getNumberBounds` now takes a number node and applies its integer format range and `multipleOf`.
  - `ast.mediaType.getKind` classifies a content entry.
  - `ast.http.getRequestGroups` and `ast.http.responses.getUnion` summarize a request and the union of success responses.
  
  `ast.schema.isString` and the `followRefs` option of `ast.schema.find` are deprecated. Use `ast.schema.is(node, 'string')` and `follow: ['ref']`. Both are removed in Kubb v6. ([#4683](https://github.com/kubb-labs/kubb/pull/4683), [`a012080`](https://github.com/kubb-labs/kubb/commit/a012080800f0b85fa33ade20157de8205bc799c8))
- Printer handlers can pass options to one child: `this.transform(node, options)` and `this.base(node, options)` merge them over `this.options` for that call only, and leave the caller's options unchanged. `this.parent` is the schema node whose handler called `this.transform`, and `printer.transform` and `printer.print` take the same optional `options`. Imports declared by nested handlers reach `printer.drainImports()`. ([#4686](https://github.com/kubb-labs/kubb/pull/4686), [`d1549be`](https://github.com/kubb-labs/kubb/commit/d1549be63c8d09467ba742633f8cb383bba0aa05))
- Import each `ast.*` namespace from its own path, so a package can extend a namespace and keep its types. ([#4687](https://github.com/kubb-labs/kubb/pull/4687), [`0973abd`](https://github.com/kubb-labs/kubb/commit/0973abdb5e8d6bb8c99e0176936af8d0d27657d8))
  
  - Adds `@kubb/ast/factory`, `/file`, `/graph`, `/http`, `/json`, `/macro`, `/mediaType`, `/node`, `/ref` and `/schema`, each the same as `ast.<name>`.
  
  ```ts
  // http.ts: everything from ast.http, plus one local helper
  export * from '@kubb/ast/http'
  export { getRetryAfter } from './retryAfter.ts'
  ```

### @kubb/core

#### Bug Fixes

- `@kubb/core` and `@kubb/kit` now export the `PluginOptions` and `ResolvedPluginOptions` types. Plugin authors can build a plugin's `Options` and `ResolvedOptions` from them instead of repeating `output`, `group`, `exclude`, `include`, and `override`. ([#4679](https://github.com/kubb-labs/kubb/pull/4679), [`0c593ee`](https://github.com/kubb-labs/kubb/commit/0c593ee5205617c1b83b63558fef10438c1b0c21))

### @kubb/renderer-jsx

#### Features

- `Const`, `Type`, `Function` and `Function.Arrow` directly in a `File` now register their own source block, and take `inline`, which lets importing files use the body in place of the name. A new `Schema` component prints a schema node with its imports.
  
  `File.Source` is deprecated and removed in Kubb v6. ([#4684](https://github.com/kubb-labs/kubb/pull/4684), [`5c048d2`](https://github.com/kubb-labs/kubb/commit/5c048d26cb61327a016d39f9f50bb5b8135cf29a))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.22.0 — Nov 19, 2026

### @kubb/core

#### Features

- Add `shared: { path }`. Schemas that several configs in an array define identically are generated once under that path. ([#4352](https://github.com/kubb-labs/kubb/pull/4352), [`80434b8`](https://github.com/kubb-labs/kubb/commit/80434b8180534bbedfc7a1b1a9d28ef953c9d486))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.21.2 — Nov 18, 2026

### @kubb/ast

#### Bug Fixes

- Add `ast.json.stringify` and `ast.json.parse` to cache a parsed spec or send it to another thread or process. ([#4663](https://github.com/kubb-labs/kubb/pull/4663), [`b7771d5`](https://github.com/kubb-labs/kubb/commit/b7771d5bda1cdd8d9cd260f738e6445123fa5690))
  
  - `ast.json.stringify(input)` writes every schema a ref points at once. A plain `JSON.stringify(input)` writes it again at every ref, which made a 618-schema spec 76 MB instead of 10 MB.
  - `ast.json.parse(text)` returns the `InputNode`, with refs to one schema sharing one object again.
  
  ```ts
  import { ast } from 'kubb/kit'
  
  const text = ast.json.stringify(input)
  const restored = ast.json.parse(text)
  ```

### @kubb/core

#### Bug Fixes

- Add `beta` to `kubb-extension.json` and `ExtensionManifest`. Set `"beta": true` while an extension is in beta. kubb.dev and Kubb Studio then show a Beta badge next to its name. ([#4671](https://github.com/kubb-labs/kubb/pull/4671), [`517823c`](https://github.com/kubb-labs/kubb/commit/517823cbaef832764bc5859f4768d5ee6099e810))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.21.1 — Nov 17, 2026

### @kubb/core

#### Bug Fixes

- Generators can read every schema in the spec from `ctx.schemas`. `ctx.driver` is deprecated: use `ctx.schemas`, `ctx.getPlugin`, `ctx.getResolver` and `ctx.memo` instead. It will be removed in the next major version. ([#4655](https://github.com/kubb-labs/kubb/pull/4655), [`6c2f7ea`](https://github.com/kubb-labs/kubb/commit/6c2f7ea97fc9c0f9ba166046c509bc12555027e1))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.21.0 — Nov 16, 2026

### @kubb/adapter-oas

#### Features

- `type: string, format: byte` is now a `string` instead of a `Blob`. OpenAPI defines `byte` as base64-encoded text, and `contentEncoding: base64` already gave a `string`. Generated types change: fields that were `Blob` are now `string`, and `plugin-zod` now emits `z.base64()` for them. ([#4651](https://github.com/kubb-labs/kubb/pull/4651), [`1784f72`](https://github.com/kubb-labs/kubb/commit/1784f727051d0e70adbce825ba2f57521f9547c5))

#### Bug Fixes

- Use `@scalar/openapi-upgrader` 0.4.9. ([#4646](https://github.com/kubb-labs/kubb/pull/4646), [`72f908c`](https://github.com/kubb-labs/kubb/commit/72f908ce84c4438149544f964d25206469668d81))

### unplugin-kubb

#### Bug Fixes

- `kubb/farm` and `unplugin-kubb/farm` now work with Farm 2. The `@farmfe/core` peer range is `^1.7.0 || ^2.0.0`, so Farm 1 projects keep working. ([#4647](https://github.com/kubb-labs/kubb/pull/4647), [`a2f1a44`](https://github.com/kubb-labs/kubb/commit/a2f1a44e1c87ac3ca168d8804f99ce6faf60273a))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.20.3 — Nov 16, 2026

### unplugin-kubb

#### Bug Fixes

- An import of a config's `input` file now loads as a spec module whatever its name, so `import { Pet } from './my-api.openapi.json'` works when `input` is `./my-api.openapi.json`. Before, only `*.openapi.yaml` and `*.openapi.yml` imports loaded. Other specs still need one of those names.
  
  Spec modules load as JavaScript in every bundler, so esbuild, Rolldown and Vite no longer parse a `.json` spec as JSON. If your app imports its `input` file as plain JSON data, that import now returns the generated module instead. ([#4644](https://github.com/kubb-labs/kubb/pull/4644), [`c96ada1`](https://github.com/kubb-labs/kubb/commit/c96ada10b94b3d87582b67ed45e58835fa7899c3))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.20.2 — Nov 15, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Rewrite the docs these packages ship for kubb.dev to lead with tables and examples. Each overview shows a config and its generated output, the adapter options are grouped by what they change, and the barrel docs now state that types go in a separate `export type` statement and that a path outside the output root fails with `KUBB_PATH_TRAVERSAL`. ([#4634](https://github.com/kubb-labs/kubb/pull/4634), [`64e5b7d`](https://github.com/kubb-labs/kubb/commit/64e5b7d1d47b743d83c07c812e05803b4c81f59b))

### @kubb/cli

#### Bug Fixes

- The CLI now sends its anonymous telemetry from a detached process, so `kubb generate`, `validate`, `mcp`, and `studio` exit as soon as their work is done. Before, the process waited up to a second for the request, about 350–500 ms on a typical connection. ([#4632](https://github.com/kubb-labs/kubb/pull/4632), [`8bb2c70`](https://github.com/kubb-labs/kubb/commit/8bb2c70425eaaa94a35ba168c6a71058da51b899))

### @kubb/core

#### Bug Fixes

- Fix three JSDoc comments to match the code. `GeneratorContext.root` is the build's output directory, the same for every plugin, not the current plugin's folder. The default `group.name` for `path` groups camelCases the first path segment. `Adapter.sources` no longer claims that a watcher rebuilds from it: `kubb generate --watch` watches only `input`. ([#4634](https://github.com/kubb-labs/kubb/pull/4634), [`64e5b7d`](https://github.com/kubb-labs/kubb/commit/64e5b7d1d47b743d83c07c812e05803b4c81f59b))

### kubb

#### Bug Fixes

- `kubb` now depends on `@kubb/kit` and `@kubb/renderer-jsx` with a caret range, like `@kubb/core`, so a plugin built against a newer patch or minor shares one copy with `kubb` instead of installing a second one. ([#4628](https://github.com/kubb-labs/kubb/pull/4628), [`9fb6ff4`](https://github.com/kubb-labs/kubb/commit/9fb6ff41e98ab792111eb237f21773cbc022fca1))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.20.1 — Nov 14, 2026

### @kubb/cli

#### Bug Fixes

- - `kubb studio` keeps the agent key in the system keychain: macOS Keychain, Windows Credential Manager, or Secret Service on Linux.
  - Without a keychain, such as in CI or a container, the key stays next to the token as before.
  - A key stored by an earlier release moves to the keychain on the next token refresh. ([#4624](https://github.com/kubb-labs/kubb/pull/4624), [`468b070`](https://github.com/kubb-labs/kubb/commit/468b070739f9672960a5b457c003083b5bc94c78))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.20.0 — Nov 14, 2026

### @kubb/adapter-oas

#### Features

- Add `pathParamsCasing: 'camelcase'` to `adapterOas()`. It renames path parameters and their `{placeholder}` in the operation path, so `GET /pets/{pet-id}` is called as `getPet({ path: { petId } })`.
  
  - `{pet-id}`, `{pet_id}`, and `{PetId}` all become `petId`, the name MSW routes and query keys then use too. Colliding names get a counter suffix (`groupId`, `groupId2`).
  - Query, header, cookie, and body names stay as the spec writes them, and the HTTP request is unchanged.
  - `@kubb/kit` adds `Url.toParamNames`, which maps each placeholder to a unique camelCase name. ([#4621](https://github.com/kubb-labs/kubb/pull/4621), [`bb7ae62`](https://github.com/kubb-labs/kubb/commit/bb7ae6260ba58943d3b5b98916f0aadce48db6ab))

### @kubb/cli

#### Bug Fixes

- - `kubb studio` no longer forgets a token another process stored while its own was being rejected.
  - Logging out waits for a running credential update. ([#4622](https://github.com/kubb-labs/kubb/pull/4622), [`d8c3d6c`](https://github.com/kubb-labs/kubb/commit/d8c3d6ca801174136aaa05fca9858cda5b2d1ae5))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.19.2 — Nov 13, 2026

### @kubb/studio

#### Bug Fixes

- `kubb studio` keeps a connected project paired.
  
  - The CLI renews its token once a day while connected.
  - Pairing creates a key that stays on the machine.
  - `@kubb/studio` adds `refreshAgentToken` and `generateAgentKey`. ([#4619](https://github.com/kubb-labs/kubb/pull/4619), [`38fe788`](https://github.com/kubb-labs/kubb/commit/38fe788f710169d5c235820b21c618331cffe512))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.19.1 — Nov 13, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Harden the Kubb Studio agent against specs it does not control.
  
  - On a Studio agent, a `$ref` only reads local files inside the project and the folder of the config's own input file. A sandbox agent reads none, and a managed agent only inside the checkout of a git input. `kubb studio --allow-file-refs` lifts the project limit, and `kubb generate` is unchanged.
  - A URL input no longer reads local files through a `$ref`.
  - A sandbox agent only fetches a URL `$ref` from public addresses, and a managed agent only checks out a git input from them.
  - Only the host's new `agentType` option of `connectAgent`, set to `'sandbox'` or `'global'`, lets Studio read a sandbox's output. Studio's own flag no longer does.
  - Studio can no longer save an `input` outside the project, or an `output.path` outside the output folder.
  - `createKubb` and an adapter's `parse` take `fileRefs`, the folders a `$ref` may read from. ([#4616](https://github.com/kubb-labs/kubb/pull/4616), [`308288f`](https://github.com/kubb-labs/kubb/commit/308288f928bdc48d4a29c80c6c0edc94bba5ccc0))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.19.0 — Nov 13, 2026

### @kubb/core

#### Features

- `memo` now also caches in a store you own: `memo(store, key, compute)` takes a `Map` or `WeakMap` and needs no build. `memo.create()` creates a store, and `memo.create({ weak: true })` one that frees an entry with its key. ([#4612](https://github.com/kubb-labs/kubb/pull/4612), [`131b6a7`](https://github.com/kubb-labs/kubb/commit/131b6a758debdbcbe255be6652a521c644cdafb4))
- `memo.create({ max })` creates a bounded store: it empties itself before the entry that would pass `max`, so a cache in a long-running process cannot grow without end. `max: 1` keeps only the last entry. ([#4614](https://github.com/kubb-labs/kubb/pull/4614), [`9575030`](https://github.com/kubb-labs/kubb/commit/9575030bd3c5ac31394ce3f2104e6c0f6aa05a71))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.8 — Nov 13, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Read a spec faster before parsing: one walk now checks for external refs, `$id` and `$anchor` targets, and Swagger 2.0 path refs, and builds JSON pointers only when a spec has an `$id` or `$anchor`. On large specs the adapter parses about 0.2 s sooner. ([#4610](https://github.com/kubb-labs/kubb/pull/4610), [`70474ee`](https://github.com/kubb-labs/kubb/commit/70474ee40bc1d331494cba67381ff961cfb66761))
- Locate diagnostics without parsing the spec a second time. On a 45 MB YAML spec, `kubb generate` prints the same locations about 16 s sooner and peaks about 620 MB lower. A large JSON spec peaks about 70 MB higher. ([#4594](https://github.com/kubb-labs/kubb/pull/4594), [`4e4af92`](https://github.com/kubb-labs/kubb/commit/4e4af929a1946e497ec8cec14f83267a40557404))

### @kubb/ast

#### Bug Fixes

- Speed up generation on large specs: the AST walk allocates less per node, an enum's literal values are read once per node, and nested barrels compute each file's exports once. ([#4601](https://github.com/kubb-labs/kubb/pull/4601), [`fd295a2`](https://github.com/kubb-labs/kubb/commit/fd295a211b6c263dd1187d6a883dfef3c8dbd330))
- `ast.schema.find` takes an optional `cache` (a `WeakMap` you keep per predicate), so repeated searches with `followRefs` skip parts of the schema graph they already searched. ([#4600](https://github.com/kubb-labs/kubb/pull/4600), [`f6ed3d2`](https://github.com/kubb-labs/kubb/commit/f6ed3d21e567705a00d071436cf2b920f6d64e3e))

### @kubb/cli

#### Bug Fixes

- Make `kubb generate` start the build as soon as the config loads in an interactive terminal, instead of waiting for the mascot animation to finish. A small spec now finishes about 0.8 seconds sooner, with the same final output. ([#4604](https://github.com/kubb-labs/kubb/pull/4604), [`e60000f`](https://github.com/kubb-labs/kubb/commit/e60000f937e4c1490bd53f0e219ef4fb8373f803))
- Make the "File changes" summary faster on a rerun with `output.clean`: hashing each line of the old output no longer copies it into an array of characters, and a regenerated file with a different length skips the SHA-1 check. The summary is the same. ([#4608](https://github.com/kubb-labs/kubb/pull/4608), [`2df0fea`](https://github.com/kubb-labs/kubb/commit/2df0fea11bbd9d37d781ac9d1f3b41779d746fdc))
- Make `kubb generate` faster on most runs: it asks npm for a newer version at most once every 24 hours, keeps the answer in `~/.kubb/cache`, and never asks in CI. ([#4605](https://github.com/kubb-labs/kubb/pull/4605), [`7f60960`](https://github.com/kubb-labs/kubb/commit/7f6096043ef795dad19c514fed8d231813610c89))
- Rerun `kubb generate` with less memory and time: the "File changes" summary no longer reads the whole output folder up front.
  
  - Add `stored` to `kubb:file:processed`: what the storage held at that path before the write, or `null` when there was nothing. ([#4597](https://github.com/kubb-labs/kubb/pull/4597), [`e9a4f90`](https://github.com/kubb-labs/kubb/commit/e9a4f904c38f7b8f433e213949d7c629228ef029))

### @kubb/core

#### Bug Fixes

- Keep each schema's import path and each resolved name for the rest of the build, and look up a `memo` hit with one map read. On the 45 MB Microsoft Graph spec, `kubb generate` uses about 3% less CPU, with the same output. ([#4602](https://github.com/kubb-labs/kubb/pull/4602), [`fc1a81d`](https://github.com/kubb-labs/kubb/commit/fc1a81d96e42dcbc39a2309352ffaaadf8c367e7))
- `kubb generate` writes and compares output files faster: it reads a stored file synchronously, skips the read for a file that is not on disk, and writes through the callback `fs` API instead of `fs/promises`. The files on disk stay the same. ([#4599](https://github.com/kubb-labs/kubb/pull/4599), [`6454ae2`](https://github.com/kubb-labs/kubb/commit/6454ae27afcbba7634df807cc36c5ebbb202735f))

### @kubb/kit

#### Bug Fixes

- Make `text.quote` about 13 times faster, with the same output. ([#4594](https://github.com/kubb-labs/kubb/pull/4594), [`4e4af92`](https://github.com/kubb-labs/kubb/commit/4e4af929a1946e497ec8cec14f83267a40557404))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.7 — Nov 12, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Correct the docs these packages ship for kubb.dev. The adapter's discriminator and enum examples show the real generated output, `unknownType` and `emptySchemaType` describe the schemas they cover, and `parserMd().print` is documented as joining strings. ([#4589](https://github.com/kubb-labs/kubb/pull/4589), [`e0cb3bb`](https://github.com/kubb-labs/kubb/commit/e0cb3bb1afa7232906eb0a87c1a0355d3c366165))

### @kubb/cli

#### Bug Fixes

- `kubb add --dry-run` and `kubb remove --dry-run` now stop after the preview instead of installing packages and editing `kubb.config.ts`. A config function receives the `reporters` selected with `--reporter`, and the `kubb studio snapshot` error names the `--package-version` flag. ([#4591](https://github.com/kubb-labs/kubb/pull/4591), [`a8facc9`](https://github.com/kubb-labs/kubb/commit/a8facc9af71d8f3ae102341348ef70ac2f0aec1a))
- `kubb generate --reporter json` now writes the run log to stderr. Stdout still holds only the JSON report. ([#4592](https://github.com/kubb-labs/kubb/pull/4592), [`209c0ee`](https://github.com/kubb-labs/kubb/commit/209c0eea91f186beb305e5f059501029abc30a64))

### @kubb/core

#### Bug Fixes

- Add `Kubb.generate(configs)`, which builds every config of a `defineConfig([...])` array and keeps going when one fails. `kubb generate`, `kubb update`, `unplugin-kubb` and `kubb studio snapshot` now use it. ([#4592](https://github.com/kubb-labs/kubb/pull/4592), [`209c0ee`](https://github.com/kubb-labs/kubb/commit/209c0eea91f186beb305e5f059501029abc30a64))
- A `type: 'method'` filter now matches in either case, so the documented `pattern: 'GET'` selects operations like `'get'` does. An `override` entry's `output` gets its `mode` from `output.path`, which fixes the `No extname found` crash for `output: { path: 'admin' }`. Core now emits `kubb:generation:summary` after `kubb:generation:end`, and the `KUBB_PATH_TRAVERSAL` message for a resolver `file.path` names the output directory. ([#4591](https://github.com/kubb-labs/kubb/pull/4591), [`a8facc9`](https://github.com/kubb-labs/kubb/commit/a8facc9af71d8f3ae102341348ef70ac2f0aec1a))

### @kubb/studio

#### Bug Fixes

- `kubb studio snapshot` now publishes every entry of a `defineConfig([...])` array in one package. `createSnapshot` takes `configs` in place of `config`. ([#4592](https://github.com/kubb-labs/kubb/pull/4592), [`209c0ee`](https://github.com/kubb-labs/kubb/commit/209c0eea91f186beb305e5f059501029abc30a64))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.6 — Nov 12, 2026

### @kubb/ast

#### Bug Fixes

- Add shared helpers for plugins: `ast.ref`, `ast.graph`, `ast.schema`, `ast.mediaType`, `ast.http`, `ast.server` and `ast.auth` in `@kubb/ast`, `casing` and `text` in `@kubb/kit`, and `resolver.groupDir` in `@kubb/core`.
  
  - `@kubb/adapter-oas` spreads a form-encoded OpenAPI 3.2 `querystring` object into one query parameter per property.
  - `@kubb/adapter-oas` reads any `application/*+json-seq` type as a stream, and reads `multipart/mixed` as one only when it declares `itemSchema`.
  - `resolver.imports({ checks: true })` skips refs in checks that cannot fail.
  
  The top-level ref, graph and schema helpers on `ast`, `ast.isHttpOperationNode`, `ast.collectSync`, `ast.optionality`, `ast.extractStringsFromNodes`, `ast.compareEnforce`, `ast.applyMacros`, `ast.nodeKinds`, `ast.schemaTypes`, `ast.findSchema`, `ast.narrowSchema`, `ast.transform`, `ast.collect`, `ast.inlineFiles` (now under `ast.macro`, `ast.node`, `ast.schema` and `ast.file`), `ast.createPrinter` and `ast.defineMacro` (now `createPrinter` and `defineMacro` from `@kubb/kit`), and `camelCase`, `pascalCase`, `extractRefName`, `syncSchemaRef`, `isStringType` and `containsCircularRef` from `@kubb/kit` are deprecated. Each one's JSDoc names its replacement. Kubb v6 removes them. ([#4583](https://github.com/kubb-labs/kubb/pull/4583), [`d6f53c7`](https://github.com/kubb-labs/kubb/commit/d6f53c7bca5506acfbe38a4cf5eb57e0d5cf1515))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.5 — Nov 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Read a `text/event-stream` item whose `event` sits next to payload fields, such as Scalar Galaxy's `{ event, planet, note }`, as the event's `data` instead of the whole event. Before, mocks dropped `planet` and `note`, the type put them on the event, and the client never filled them. An item that declares `data`, or only the SSE fields `event`, `id` and `retry`, is still read as the whole event. ([#4581](https://github.com/kubb-labs/kubb/pull/4581), [`bfc1645`](https://github.com/kubb-labs/kubb/commit/bfc1645e9841400339d7d1add52fcc57ba3da3d6))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.4 — Nov 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Type the `data` of a `text/event-stream` event from its `contentSchema` when the event is a `$ref` to a component, as a `oneOf` member or as the whole `itemSchema`, the same as inline events. The component itself keeps `data` as a string wherever it is used outside the stream. ([#4579](https://github.com/kubb-labs/kubb/pull/4579), [`e06edf3`](https://github.com/kubb-labs/kubb/commit/e06edf321c8b49eb756468cce9437bd30e41643e))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.3 — Nov 11, 2026

### @kubb/ast

#### Bug Fixes

- Sort imports by the specifier written in the file, the POSIX path relative to the importing file, so Windows and macOS/Linux generate the same import order. Parent imports (`../`) now come before sibling imports (`./`). ([#4577](https://github.com/kubb-labs/kubb/pull/4577), [`4b0255c`](https://github.com/kubb-labs/kubb/commit/4b0255c9d39347d6c5b0a894786b77475f3eb99a))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.2 — Nov 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Fix schemas found in real OpenAPI documents.
  
  - An `allOf` member that points at an alias `$ref` gives its properties to a `required`-only sibling, where they were `unknown`.
  - A discriminator member with a nullable enum keeps its own value, where it got the schema name.
  - A boolean schema (`true` or `false`) no longer stops the run.
  - A `content` parameter keeps its `encoding` on the new `ParameterNode.encoding` field. ([#4574](https://github.com/kubb-labs/kubb/pull/4574), [`4348127`](https://github.com/kubb-labs/kubb/commit/434812729fb79c20fe1e13cbd4318bc4e6341f07))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.1 — Nov 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- An operation with an empty `servers` list now gets its path item's servers, since an empty list overrides nothing. ([#4570](https://github.com/kubb-labs/kubb/pull/4570), [`3a2e84d`](https://github.com/kubb-labs/kubb/commit/3a2e84de3457e4d532174ed2b9d2c2f3d3b940b9))
- Apply the keywords next to a component schema's `$ref` together with its target. Such a schema used to become a plain copy of the target, so its own `description`, `required`, `properties`, `if`/`then`/`else`, `dependentRequired` and `dependentSchemas` were dropped. An `allOf` next to the `$ref` keeps its members, and an `allOf` member's `conditionals` are no longer replaced by the ones of the schema around it. ([#4570](https://github.com/kubb-labs/kubb/pull/4570), [`3a2e84d`](https://github.com/kubb-labs/kubb/commit/3a2e84de3457e4d532174ed2b9d2c2f3d3b940b9))

### @kubb/ast

#### Bug Fixes

- Write a status range in lower case. The adapter turns a response key such as `2XX` into `2xx`, and `StatusCode` lists `2xx` to `5xx`. The response `pointer` keeps the key as the document spells it. `camelCase` and `pascalCase` keep a range such as `2xx` as one word, so `listPets Status 2xx` becomes `listPetsStatus2xx` instead of `listPetsStatus2Xx`. ([#4572](https://github.com/kubb-labs/kubb/pull/4572), [`15e3b83`](https://github.com/kubb-labs/kubb/commit/15e3b836bfd1163d806c3dd73fcb8583919db6b8))
- Cycle detection, `include` filtering and imports now see the schemas inside `conditionals`, `contains` and a string's `content`. `findCircularSchemas` and `collectUsedSchemaNames` follow refs in these fields, so a cycle through them is detected and an `include` filter keeps a schema only they reference. `resolver.imports` and `collectImportedRefNames` add those refs only with `checks: true`, which a plugin that prints these checks passes. `transform` and `collect` still skip these fields. ([#4570](https://github.com/kubb-labs/kubb/pull/4570), [`3a2e84d`](https://github.com/kubb-labs/kubb/commit/3a2e84de3457e4d532174ed2b9d2c2f3d3b940b9))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.0 — Nov 10, 2026

### @kubb/adapter-oas

#### Features

- Read the OpenAPI 3.0, 3.1 and 3.2 fields the adapter skipped, so plugins get every field that affects generated code.
  
  ### Added
  
  - `meta` gets `summary`, `termsOfService`, `contact`, `license`, `externalDocs`, `tags` and `auth`. `InputServer` gets `name`.
  - `meta.tags` entries have `summary`, `parent` and `kind`. With `group: { type: 'tag' }`, a child tag's folder sits inside its parent's, such as `animals/cats/`.
  - `OperationNode` gets `externalDocs` and `auth`. `auth` comes from the operation, or else the document.
  - `ResponseNode` gets `summary`, `headers` and `links`.
  - `ParameterNode` gets `examples`, `deprecated` and `allowEmptyValue`. `ParameterStyle` gets the 3.2 `cookie` style.
  - `ContentNode` gets `examples`, `prefixEncoding` and `itemEncoding`. `EncodingNode` gets `encoding`, `prefixEncoding` and `itemEncoding`, for `multipart/mixed` and nested multipart bodies.
  - `ExampleNode` holds one example. A 3.2 `dataValue` becomes `value`, and `serializedValue` is kept.
  - Schema nodes get `externalDocs` and `conditionals`: one `{ if, then, else }` entry for `if`/`then`/`else` and for each `dependentRequired` and `dependentSchemas` key.
  - Array nodes get `contains` with the `schema` some items must match and, from `minContains` and `maxContains`, how many (`min`, `max`). String nodes get `content` with the `mediaType`, `encoding` and parsed `schema` of the value they encode.
  - `StatusCode` includes ranges such as `2XX`.
  
  ### Changed
  
  - `$self` sets the base URI that relative `$ref`s resolve against.
  - A `$ref` to a schema's `$id`, `$anchor` or `$dynamicAnchor`, and a `$dynamicRef`, resolve like a local `$ref`. Before, an anchor ref failed as not found and an `$id` URL was fetched.
  - `unevaluatedProperties` and `unevaluatedItems` close or type extra keys and tuple items when `additionalProperties` or `items` is absent, and no `allOf`, `anyOf`, `oneOf`, `if`, `dependentSchemas` or `$ref` sits beside them.
  - A discriminator without `propertyName`, optional from 3.2, no longer crashes the parse. Its `defaultMapping` schema joins the union.
  - A response without `description` parses.
  
  ### Deprecated
  
  These fields stay filled, so existing code keeps working. They are removed in Kubb v6.
  
  | Deprecated                                             | Use instead                                        |
  | ------------------------------------------------------ | -------------------------------------------------- |
  | `minProperties`, `maxProperties` on object nodes       | `min`, `max`, as on string, array and number nodes |
  | `exclusiveMinimum`, `exclusiveMaximum` on number nodes | `exclusive: { min, max }`                          |
  
  ```diff
  - { type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 100 }
  + { type: 'number', exclusive: { min: 0, max: 100 } }
  ```
  
  ### Removed
  
  `meta.securitySchemes` and `InputSecurityScheme` are replaced by `meta.auth` and `AuthScheme`. Each scheme's `credential` has the same shape as the `Auth` object that `@kubb/plugin-fetch` and `@kubb/plugin-axios` pass to your `auth` resolver, so the AST and the generated client share one format:
  
  - `http` with `scheme` (`bearer`, `basic`, or another such as `digest`) and `bearerFormat`.
  - `apiKey` with `in` and `name`.
  - `oauth2` with its `flows`, including the 3.2 `deviceAuthorization`, and `metadataUrl`.
  - `openIdConnect` with the discovery `url`.
  - `mutualTLS`.
  
  A scheme a client cannot place, such as an `apiKey` outside a header, query or cookie, is left out.
  
  ```ts
  // before: meta.securitySchemes
  { name: 'api_key', type: 'apiKey', in: 'header', parameterName: 'X-API-Key' }
  // after: meta.auth
  { name: 'api_key', credential: { type: 'apiKey', in: 'header', name: 'X-API-Key' } }
  ```
  
  `OperationNode.auth` lists alternatives, each a list of `{ scheme, scopes }`. A 3.2 key that names a scheme by URI becomes the scheme name. ([#4561](https://github.com/kubb-labs/kubb/pull/4561), [`86bafb5`](https://github.com/kubb-labs/kubb/commit/86bafb5c1e24d39ce61dd891f198944fa0e8388c))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.17.1 — Nov 10, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Type a `format: binary` body as a blob when its schema also has a `description`, `title`, `example`, or another annotation. The OpenAPI 3.1 upgrade drops `format: binary` and leaves the annotation, so the body became `unknown`. The annotation is kept on the blob schema. ([#4559](https://github.com/kubb-labs/kubb/pull/4559), [`affd204`](https://github.com/kubb-labs/kubb/commit/affd2049f0ea59920773189341b1c617d9b3d03a))
- Give a response without content an empty `contentType` (`''`) instead of the request's media type. A body-less `304` on an operation with a `text/plain` request body was typed as `string`, while the client returns `undefined`. The adapter `contentType` option no longer adds its media type to a response without content either. ([#4559](https://github.com/kubb-labs/kubb/pull/4559), [`affd204`](https://github.com/kubb-labs/kubb/commit/affd2049f0ea59920773189341b1c617d9b3d03a))
- Leave array and primitive members of a discriminated `oneOf`/`anyOf` without the discriminant intersection. Only an object can carry the discriminator property, so `ContentDirectory & { type: 'array' }` matched no value and Zod rejected every directory listing. ([#4559](https://github.com/kubb-labs/kubb/pull/4559), [`affd204`](https://github.com/kubb-labs/kubb/commit/affd2049f0ea59920773189341b1c617d9b3d03a))
- Report `KUBB_UNSUPPORTED_FORMAT` once per format, at the first schema that uses it, with the number of schemas that use it. The Stripe spec printed 826 warnings for three formats and now prints three. ([#4559](https://github.com/kubb-labs/kubb/pull/4559), [`affd204`](https://github.com/kubb-labs/kubb/commit/affd2049f0ea59920773189341b1c617d9b3d03a))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.17.0 — Nov 9, 2026

### @kubb/adapter-oas

#### Features

- Keep `servers` declared on a path item or an operation, such as an upload or streaming host. `OperationNode` gets an optional `servers` field from the operation's `servers`, else its path item's, mapped the same way as `InputMeta.servers`: entries without a `url` are dropped and variable defaults are filled in. The field is absent when neither declares servers, so plugins fall back to the document's servers. ([#4554](https://github.com/kubb-labs/kubb/pull/4554), [`e2700e9`](https://github.com/kubb-labs/kubb/commit/e2700e9c8cd2cd8e4d1520e9f40a12e44485de9b))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.16.1 — Nov 7, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Warn with `KUBB_DUPLICATE_DISCRIMINATOR` when two `oneOf`/`anyOf` members pin the declared `discriminator` property to the same value, pointing at the union in the spec. Such a union can't pick a branch, and Zod's `z.discriminatedUnion` throws `Duplicate discriminator value` on the first parse. ([#4538](https://github.com/kubb-labs/kubb/pull/4538), [`0d23171`](https://github.com/kubb-labs/kubb/commit/0d23171d4b30d4944fdd7686c9bc32d10638dded))

### @kubb/kit

#### Bug Fixes

- Keep `macroSimplifyUnion` as a deprecated alias of `macroDedupeUnion`. A plugin built before the rename in 5.16, such as `@kubb/plugin-axios` 5.12, imports the old name and crashed with `Cannot read properties of undefined (reading 'input')` in `composeMacros`. Update the import to `macroDedupeUnion`; the alias goes away in the next major. ([#4552](https://github.com/kubb-labs/kubb/pull/4552), [`3808bbf`](https://github.com/kubb-labs/kubb/commit/3808bbf7dd17df952f10066352847dccb9625951))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle), [@tombeckenham](https://github.com/tombeckenham)

## v5.16.0 — Nov 6, 2026

### @kubb/adapter-oas

#### Features

- Read the OpenAPI 3.2 fields for streamed responses, so plugins can type `text/event-stream`, JSON Lines, NDJSON and JSON Text Sequence content. ([#4541](https://github.com/kubb-labs/kubb/pull/4541), [`1acf140`](https://github.com/kubb-labs/kubb/commit/1acf14004f35caabadc422e0d1353f2aade0cfd6))
  
  - `ContentNode` gets `stream` with the item `schema` and `shape` for a stream of items. `schema` holds the same item node, so a plugin that only reads `schema` types one item.
  - A `text/event-stream` item schema becomes one event type per `oneOf` member, with `event` as a literal and `data` typed from `contentSchema`.
  - The adapter also reads `in: querystring` parameters, `$ref`s into `components.mediaTypes`, `additionalOperations`, and `discriminator.defaultMapping`.
  
  ```yaml
  text/event-stream:
    itemSchema:
      required: [event]
      properties:
        event: { type: string }
        data: { type: string }
      oneOf:
        - properties:
            event: { const: message_delta }
            data: { contentMediaType: application/json, contentSchema: { $ref: '#/components/schemas/MessageDelta' } }
        - properties:
            event: { const: ping }
  ```
  
  ```ts
  type StreamEvent = { event: 'message_delta'; data: MessageDelta } | { event: 'ping'; data?: string }
  ```

### @kubb/kit

#### Bug Fixes

- Keep the enum values in a union of a plain scalar and an enum, such as `anyOf: [{ type: string }, { type: string, enum: [gpt-a, gpt-b] }]`. Before, the enum was dropped and the union generated as plain `string` or `z.string()`. With `@kubb/plugin-ts` and `@kubb/plugin-zod` it now generates `(string & {}) | 'gpt-a' | 'gpt-b'` and `z.union([z.string(), z.enum(['gpt-a', 'gpt-b'])])`.
  
  Rename `macroSimplifyUnion` to `macroDedupeUnion`, since it now only drops repeated union members. Update imports from `kubb/kit` or `@kubb/kit` to the new name. ([#4536](https://github.com/kubb-labs/kubb/pull/4536), [`42ab9ba`](https://github.com/kubb-labs/kubb/commit/42ab9baf19853ed3330ee0768ff58fdb39654667))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.15.4 — Nov 5, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Drop enum values that break the schema's `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum` or `multipleOf`, so `{ type: integer, enum: [0, 1], minimum: 1 }` generates `1` instead of `0 | 1`. The matching `x-enumNames` and `x-enumDescriptions` entries are dropped with them. ([#4526](https://github.com/kubb-labs/kubb/pull/4526), [`4da8f04`](https://github.com/kubb-labs/kubb/commit/4da8f04ab1f1fcd79211c07e61675da490c40384))
- Parse a JSON spec with `JSON.parse`, about ten times faster than `js-yaml` on the same file. A duplicate key in JSON input now keeps the last value, as every JSON parser does, instead of failing with `KUBB_INVALID_DOCUMENT`. YAML input is unchanged and still rejects duplicate keys. ([#4522](https://github.com/kubb-labs/kubb/pull/4522), [`cedadee`](https://github.com/kubb-labs/kubb/commit/cedadee165b66dadd06dd47ad5f90c82e5e95d35))
- Keep the values of an `enum` that also has a `format`, such as `type: integer, format: int32`. These enums generated as a plain `number` (or `z.int32()`) and now generate a union of their values, such as `0 | 1 | 2`, under the same type name. Enums whose format prints as `Date`, `bigint` or `Blob` are unchanged.
  
  Keep each `x-enumNames` and `x-enumDescriptions` entry with its own value when the enum holds `null`, such as `enum: [null, 0, 1]`. Before, the names shifted by one and the last one was dropped. ([#4526](https://github.com/kubb-labs/kubb/pull/4526), [`4da8f04`](https://github.com/kubb-labs/kubb/commit/4da8f04ab1f1fcd79211c07e61675da490c40384))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.15.3 — Oct 29, 2026

### @kubb/cli

#### Bug Fixes

- Make `kubb generate` up to 4 times faster on large specs that raise many diagnostics or write thousands of files.
  
  - Index the spec once per run for diagnostic code frames, instead of splitting it into lines for every diagnostic. Cloudflare's 27.7 MB spec, with 239 deprecation notices, drops from 60 s to about 14 s.
  - Count the "File changes" summary from each file as it is written, instead of reading the whole output back afterwards, and read the previous output while the plugins generate.
  - Print only the start and end of the write in plain output, such as CI logs and piped runs, instead of one line per file. `--log-level verbose` still lists every file.
  - Add the `kubb:file:processed` hook, which carries each file's source as it is handed to the storage. ([#4517](https://github.com/kubb-labs/kubb/pull/4517), [`a5be80b`](https://github.com/kubb-labs/kubb/commit/a5be80bd925d51870e2db04435797005882593f8))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.15.2 — Oct 29, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Publish dependencies on `@kubb/core` and `@kubb/ast` as caret ranges instead of exact versions. A plugin that pulls in a newer `@kubb/parser-ts`, `@kubb/kit`, or `@kubb/renderer-jsx` can now share the project's `@kubb/core` and `@kubb/ast` when the project's version is the same or newer, instead of installing a second copy. ([#4513](https://github.com/kubb-labs/kubb/pull/4513), [`deb28f5`](https://github.com/kubb-labs/kubb/commit/deb28f556f06885d034f12f5c5b083d53269cf10))

### @kubb/ast

#### Bug Fixes

- Remove `InputMeta.circularNames` and `InputMeta.enumNames`, so `InputMeta` only holds plain document metadata. A generator that needs either set builds it once per build with `ctx.memo`:
  
  ```ts
  const schemas = ctx.driver.inputNode?.schemas ?? []
  const circularNames = ctx.memo('circularNames:set', () => ast.findCircularSchemas(schemas))
  const enumNames = ctx.memo('enumNames:set', () => new Set(schemas.flatMap((schema) => (schema.type === 'enum' && schema.name ? [schema.name] : []))))
  ```
  
  `BannerMeta` loses both fields too. Kubb Studio now stores and sends `meta` as it is. ([#4508](https://github.com/kubb-labs/kubb/pull/4508), [`0722a70`](https://github.com/kubb-labs/kubb/commit/0722a7032f14e10bcfe22df4e09ec867b51b174d))
- Remove exports that nothing in Kubb or the official plugins used, and trim the code behind the rest. Generated output does not change.
  
  - Remove `ast.forEachChild`, `ast.forEachSchema`, `ast.composeMacros`, `ast.isVirtualFile`, `ast.findCircularSchemasFromGraph`, and the `ParentOf` type. `VisitorContext` is now `{ parent?: Node }`. Use `ast.collect` to walk nodes and `ast.applyMacros` to run macros.
  - Remove `macroRenameSchema` from `kubb/kit`. The macros guide shows its source to copy into your project.
  - Warn with a `DeprecationWarning` when a printer handler returns a TypeScript compiler node to `print` from `@kubb/parser-ts`. Compiler nodes still print, and support for them is removed in the next major; return a string.
  - Remove `Hookable.setMaxListeners` and the `KubbInfoContext`, `KubbSuccessContext`, and `KubbWarnContext` aliases of `KubbMessageContext`.
  - Remove `ctx.cache` and the `NodeCache` type, so `ctx.memo` and `resolver.memo` are the one way to cache. Replace `ctx.cache.ensureItem(key, compute)` with `ctx.memo(key, compute)` and put the node in the key, such as `plugin-ts:imports:${node.operationId}`.
  - Remove the Vitest-backed test helpers: `@kubb/core/mocks`, `@kubb/kit/testing`, and `kubb/kit/testing` are gone, and no package lists Vitest as a peer dependency. Copy the helpers you use from [kubb-labs/plugins](https://github.com/kubb-labs/plugins/blob/main/configs/mocks.ts) into your own test setup. ([`cc0c35a`](https://github.com/kubb-labs/kubb/commit/cc0c35ae2c95b3114d6f9bdb1844a515f9b4b4d4))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.15.1 — Oct 29, 2026

### @kubb/ast

#### Bug Fixes

- `InputMeta.circularNames` and `InputMeta.enumNames` are now `ReadonlySet<string>` instead of arrays, so a generator calls `ctx.meta.enumNames.has(name)` without building its own set. Code that reads them as arrays needs `.has` instead of `.includes`, `.size` instead of `.length`, and `[...meta.enumNames]` for array methods. `new Set(meta.enumNames)` keeps working. This includes `banner` and `footer` functions, whose `BannerMeta` extends `InputMeta`. Kubb Studio still stores and sends both fields as arrays. ([#4506](https://github.com/kubb-labs/kubb/pull/4506), [`3a72a21`](https://github.com/kubb-labs/kubb/commit/3a72a21877a63d35c7ed89d03bb375fb10ccbd26))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.15.0 — Oct 28, 2026

### @kubb/cli

#### Features

- Add `kubb studio permissions` to change the permissions saved for a project. It shows the same list as `kubb studio`, with the saved answers checked, and keeps the pairing. Before, the only way to undo an answer was to edit `credentials.json` or pair again with `kubb studio login`. ([`2e33928`](https://github.com/kubb-labs/kubb/commit/2e339283d80a0c9295cca6325a9ee1903b4cb74c))

#### Bug Fixes

- Make `kubb generate` about 0.25 s faster on every run. The update check no longer delays the build: the notice prints at the end only when the registry answered in time. The telemetry request runs in the background with a 1 s cap. `kubb generate` no longer loads the code of the other commands, and source maps load only when `KUBB_DEBUG` is set. ([#4500](https://github.com/kubb-labs/kubb/pull/4500), [`893ac1c`](https://github.com/kubb-labs/kubb/commit/893ac1cd7be6890665eb3160d28ca59968203d61))

### @kubb/core

#### Bug Fixes

- Speed up `output.clean`. Files written into the cleaned output are no longer read back first, and `fsStorage` moves the previous output aside and deletes it in the background while the new files are written. ([#4499](https://github.com/kubb-labs/kubb/pull/4499), [`28ffd24`](https://github.com/kubb-labs/kubb/commit/28ffd2499f21e1c02e5f218934f6b8c338cb6088))

### @kubb/kit

#### Features

- Add `this.memo(key, compute)` to every resolver, one cache per plugin per build, and `ctx.memo` plus the `memo()` composable, one cache per build shared by every plugin. Register a key prefix and its value type in `Kubb.MemoRegistry` to type the value. Export `camelCase` and `pascalCase` from `@kubb/kit` and `@kubb/core`, so a plugin computes each name once per build. Cache `Resolver.resolveName` allocations, `ast.refName`, and the TypeScript parser's relative import paths, and dedent text nodes in one pass. Generated output is unchanged; a large spec generates about 10% faster. ([#4501](https://github.com/kubb-labs/kubb/pull/4501), [`0c8fdae`](https://github.com/kubb-labs/kubb/commit/0c8fdae58ea25c7f60d44ab3191343d1be3bac3b))

#### Bug Fixes

- Speed up `macroSimplifyUnion` on specs whose unions reference large components, with the same output. A union member that is a `$ref` is now compared by its pointer instead of by its whole resolved schema, so a spec such as Stripe's generates in about half the time. ([#4491](https://github.com/kubb-labs/kubb/pull/4491), [`cb44deb`](https://github.com/kubb-labs/kubb/commit/cb44deb8b1f908698056cea357d7017e2dd25236))

### @kubb/plugin-barrel

#### Features

- Add named service namespace exports alongside standalone operation functions with `output.barrel.namespace`.
  
  - Enable nested barrels and export each immediate subdirectory under its PascalCase name.
  - Forward service namespaces through an enabled root barrel.
  - Keep standalone fetch functions available for React Query hooks and options.
  
  ```ts
  pluginFetch({
    output: { path: 'client', barrel: { type: 'named', namespace: true } },
    group: { type: 'tag', name: ({ group }) => `${group}Service` },
  })
  ```
  
  Import the generated service with `import { PetService } from './gen/client'` and call `PetService.getPet(...)`. ([#4487](https://github.com/kubb-labs/kubb/pull/4487), [`5382d23`](https://github.com/kubb-labs/kubb/commit/5382d234d5d44bf8e70b8242bf79f918abf2f0fe))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.6 — Oct 27, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Report a `$ref` that Kubb cannot read inside an `x-` vendor extension as a `KUBB_REF_NOT_FOUND` warning instead of an error. Kubb never reads extensions, so such a ref cannot change the output, and a spec like Spotify's no longer fails generation over it. ([#4479](https://github.com/kubb-labs/kubb/pull/4479), [`33338d0`](https://github.com/kubb-labs/kubb/commit/33338d01e0eb8b08b1ae0b59ac1e661abf48b031))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.5 — Oct 27, 2026

### @kubb/core

#### Bug Fixes

- Resolve relative `$ref` files in inline input and parsed objects against `root`, the way a file input already does. A `$ref` to a file or URL Kubb cannot read now reports `KUBB_REF_NOT_FOUND` at the key that holds it, instead of leaving the type as `unknown`. The new `adapter.sources` lists the files and URLs the last parse read, and `generateModule` returns them, so a watcher can rebuild when a `$ref` file changes. ([#4478](https://github.com/kubb-labs/kubb/pull/4478), [`55c67b7`](https://github.com/kubb-labs/kubb/commit/55c67b794f9df920fee95c34174546ba2352d294))
- Let `resolveName`'s `normalize` return several names, so a declaration that emits more than one identifier takes a name only when all of them are free. A plugin naming an enum no longer has to allocate its value and its type alias in two passes. ([#4475](https://github.com/kubb-labs/kubb/pull/4475), [`17fd32e`](https://github.com/kubb-labs/kubb/commit/17fd32e5d646886a1c782a4d9c77b3ce3b1279eb))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.4 — Oct 27, 2026

### @kubb/core

#### Bug Fixes

- Add `Resolver.reserveNames` and `Resolver.resolveName` to prevent duplicate exports. Keys can be strings or arrays. The driver reserves component names after applying macros and filters. ([#4474](https://github.com/kubb-labs/kubb/pull/4474), [`1d4b33e`](https://github.com/kubb-labs/kubb/commit/1d4b33ef610283e85589b7bb451613c8e341e654))

### @kubb/kit

#### Bug Fixes

- Prevent union simplification from crashing on large schemas with shared references, including Stripe's OpenAPI specification. ([#4472](https://github.com/kubb-labs/kubb/pull/4472), [`7eec525`](https://github.com/kubb-labs/kubb/commit/7eec5257fc76c77dba12e7ba69eda3e6b234ffaf))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.3 — Oct 26, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Preserve parent `required` fields declared in `oneOf` and `anyOf` members without changing the referenced component schemas. ([#4471](https://github.com/kubb-labs/kubb/pull/4471), [`78416ca`](https://github.com/kubb-labs/kubb/commit/78416ca94c1e79ab1b8eac5dbb4cb4763c409cde))

### @kubb/kit

#### Bug Fixes

- Drop repeated members from unions, so `oneOf: [string, string, number]` becomes `string | number` for every plugin. ([#4468](https://github.com/kubb-labs/kubb/pull/4468), [`5283f77`](https://github.com/kubb-labs/kubb/commit/5283f774f1d521e6663ff4effd11bec852bc6335))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.2 — Oct 25, 2026

### @kubb/adapter-oas

#### Bug Fixes

- A schema that is a single-member `allOf` around a `$ref` is no longer resolved to `unknown` as an alias cycle with itself. ([#4464](https://github.com/kubb-labs/kubb/pull/4464), [`a6b88a1`](https://github.com/kubb-labs/kubb/commit/a6b88a1c4daf7d1a5eceff26cc49fa16879db14d))
- An `encoding` style outside the OpenAPI set is no longer carried onto the request body content. ([#4465](https://github.com/kubb-labs/kubb/pull/4465), [`33511d0`](https://github.com/kubb-labs/kubb/commit/33511d0e677a39cfc1d6ca3b63a742a4d61c9210))
- A parameter `style` outside the OpenAPI set is no longer carried onto the parameter. ([#4466](https://github.com/kubb-labs/kubb/pull/4466), [`ed7acf0`](https://github.com/kubb-labs/kubb/commit/ed7acf0a52ae7a6a43f5e3e5c636bb618413db26))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.1 — Oct 25, 2026

### @kubb/adapter-oas

#### Bug Fixes

- An `allOf` member that only holds annotations (`description`, `title`, `example`) or `if`/`then`/`else` no longer becomes `unknown`. The annotations move onto the parent schema. The conditional keywords are dropped, not enforced. ([#4456](https://github.com/kubb-labs/kubb/pull/4456), [`8afa63a`](https://github.com/kubb-labs/kubb/commit/8afa63a7e317847adad2f379580455bb25b48264))
- An `allOf` member that only lists `required` next to a `$ref` or properties no longer becomes `unknown`. The listed properties now keep their schema and stay required in the generated types, Zod schemas and fakers. ([#4454](https://github.com/kubb-labs/kubb/pull/4454), [`2ad4d2e`](https://github.com/kubb-labs/kubb/commit/2ad4d2ef8b4caa2078957ba67c5f46420bf2dbc7))
- Discriminator mapping keys now take the type of the discriminator property. An `integer`, `number` or `boolean` discriminator produces `type_id: 1` or `z.literal(1)` instead of the string `'1'`, so the union members no longer collapse to `never` and valid payloads pass validation. ([#4458](https://github.com/kubb-labs/kubb/pull/4458), [`3b0dd7f`](https://github.com/kubb-labs/kubb/commit/3b0dd7fb34d027674662999df4a5087cddeda655))
- A `$ref` to a path outside `components.schemas`, such as `#/paths/~1foo/get/responses/200/content/application~1json/schema/items`, is now inlined. Before, it was named after its last segment and imported from a file that was never generated, so the output failed to compile. ([#4459](https://github.com/kubb-labs/kubb/pull/4459), [`7c4a046`](https://github.com/kubb-labs/kubb/commit/7c4a046eb323f07f709792b8a2c542a2f2890ca5))
- A child schema that extends a discriminated parent through `allOf` and declares its own discriminator for grandchildren no longer collapses to `never`. The parent's discriminator property now accepts the keys of every level, the child keeps the parent's type, and a grandchild narrows to its own mapping key. ([#4460](https://github.com/kubb-labs/kubb/pull/4460), [`d3a7f26`](https://github.com/kubb-labs/kubb/commit/d3a7f26c7e6ea3299af57521c33efc64cd357898))
- A `const` next to a `$ref` (OpenAPI 3.1) is no longer dropped. The property narrows to the literal, so a `z.discriminatedUnion` over members that pin the discriminator to different values no longer throws `Duplicate discriminator value`. ([#4455](https://github.com/kubb-labs/kubb/pull/4455), [`92f04a2`](https://github.com/kubb-labs/kubb/commit/92f04a27f0241bf34c0b50aa5a4810dedef6f741))
- A Swagger 2.0 spec that uses the same external `$ref` twice inside a response schema no longer fails with `KUBB_REF_NOT_FOUND`. The bundler's second reference pointed at the old `responses/200/schema` location, which the upgrade to 3.x moves, so such references are now inlined before the upgrade. ([#4457](https://github.com/kubb-labs/kubb/pull/4457), [`399c6cd`](https://github.com/kubb-labs/kubb/commit/399c6cd9708540baabc40c2fa6ce9fd4aea81528))
- Two schemas that only `$ref` each other no longer print a self-referencing type such as `export type Baz = Baz`. A chain of pure aliases that leads back to itself now resolves to `unknown`. ([#4461](https://github.com/kubb-labs/kubb/pull/4461), [`c643855`](https://github.com/kubb-labs/kubb/commit/c643855cb48b6fb391b252095c299f2586d9f9fe))
- An unquoted `swagger: 2.0` (parsed by YAML as the number `2`) is now upgraded like `swagger: '2.0'`, so its `definitions` are no longer dropped. ([#4456](https://github.com/kubb-labs/kubb/pull/4456), [`8afa63a`](https://github.com/kubb-labs/kubb/commit/8afa63a7e317847adad2f379580455bb25b48264))

### @kubb/ast

#### Bug Fixes

- Each request body content entry now carries an `encoding` record with the `contentType`, `style`, `explode` and `allowReserved` of every property that sets one in the spec. ([#4463](https://github.com/kubb-labs/kubb/pull/4463), [`1449d70`](https://github.com/kubb-labs/kubb/commit/1449d701f5a0eb897e4118297cbe8f3272e2073b))
- A `$ref` to a component whose name contains `/` or `~` now resolves to the same name as the component. The last segment of the pointer is decoded the way the resolver does it: percent-escapes first, then `~1` and `~0` (RFC 6901). Before, `#/components/schemas/a~1b~0c` imported `A1B0C` from a file that was never emitted, because the component itself is `a/b~c` and is emitted as `ABc`. ([#4462](https://github.com/kubb-labs/kubb/pull/4462), [`1decec7`](https://github.com/kubb-labs/kubb/commit/1decec7d7503cd18cfd04cfccf3c82d66758777b))

### @kubb/cli

#### Bug Fixes

- `kubb update <id>` now exits with code 1 when it skips a named extension because it needs a newer Kubb or Node.js. Kubb Studio no longer reports such an update as a success. ([#4440](https://github.com/kubb-labs/kubb/pull/4440), [`004e504`](https://github.com/kubb-labs/kubb/commit/004e5042a9e994064a1cb84ab58c677641375060))

### @kubb/core

#### Bug Fixes

- A loop of schemas that only `$ref` each other now reports a `KUBB_ALIAS_CYCLE` warning, in addition to resolving to `unknown`. ([#4461](https://github.com/kubb-labs/kubb/pull/4461), [`c643855`](https://github.com/kubb-labs/kubb/commit/c643855cb48b6fb391b252095c299f2586d9f9fe))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.0 — Oct 25, 2026

### @kubb/ast

#### Features

- Add inline sources. Files that import a source marked `inline: { expression }` get the expression in place of the name, and a file whose sources are all inline is not written. The parser for the file's extension supplies the language rules through the new `inline` member, which `parserTs` implements. ([#4438](https://github.com/kubb-labs/kubb/pull/4438), [`065536e`](https://github.com/kubb-labs/kubb/commit/065536e7ffab544375efe7b96623e739b64d215c))
  
  ```tsx
  <File.Source name="AddPetStatus200" isTypeOnly isExportable inline={{ expression: 'Pet' }}>
    {`export type AddPetStatus200 = Pet`}
  </File.Source>
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.13.1 — Oct 24, 2026

### @kubb/ast

#### Bug Fixes

- Add direct child and schema traversal helpers, early schema lookup, and ref resolution to the AST package.
  
  - Expose `forEachChild`, `forEachSchema`, `findSchema`, and `resolveRef`.
  - Keep OpenAPI `propertyNames` schemas on typed object nodes. ([#4437](https://github.com/kubb-labs/kubb/pull/4437), [`60b7227`](https://github.com/kubb-labs/kubb/commit/60b7227708943526c0eab6315fc88031d3783495))

### @kubb/cli

#### Bug Fixes

- `kubb add` writes parsers into `kubb.config.ts`, and `kubb update <id>` exits with code 1 when the id is not installed. ([#4431](https://github.com/kubb-labs/kubb/pull/4431), [`368c76c`](https://github.com/kubb-labs/kubb/commit/368c76c40726c25b496fd6812916607bafce2540))
- `kubb add` and `kubb init` edit `kubb.config.ts` without `@kubb/studio`. The config editor uses `yuku-parser` instead of `magicast`.
  
  Breaking: `applyConfigEdits` and `writeConfigEdits` are now `editConfig` and `editConfigFile`, and the `set` and `remove` operations are now `set-option` and `remove-option`. ([#4433](https://github.com/kubb-labs/kubb/pull/4433), [`8fdd6a5`](https://github.com/kubb-labs/kubb/commit/8fdd6a5e78ca66a285a068fdaa69f740a98d4fb8))
- `kubb remove` ignores plugins Studio switched off, and `kubb add` stops before installing a parser when there is no config. ([#4435](https://github.com/kubb-labs/kubb/pull/4435), [`8f9cc98`](https://github.com/kubb-labs/kubb/commit/8f9cc98c015184a80d148664d806bac4ca12ce40))
- Add `kubb remove <id>` and the `--allow-remove` permission for Studio. ([#4431](https://github.com/kubb-labs/kubb/pull/4431), [`368c76c`](https://github.com/kubb-labs/kubb/commit/368c76c40726c25b496fd6812916607bafce2540))

### @kubb/core

#### Bug Fixes

- Skip the Kubb version check for extensions on a canary build. ([#4436](https://github.com/kubb-labs/kubb/pull/4436), [`1f14f43`](https://github.com/kubb-labs/kubb/commit/1f14f43847e0a8d8317e60f3f50dcc0ce286bd63))

### @kubb/studio

#### Bug Fixes

- The agent marks each installed extension that ships with `kubb` as `bundled`. ([#4435](https://github.com/kubb-labs/kubb/pull/4435), [`8f9cc98`](https://github.com/kubb-labs/kubb/commit/8f9cc98c015184a80d148664d806bac4ca12ce40))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.13.0 — Oct 24, 2026

### @kubb/adapter-oas

#### Features

- Require Node.js 22.22+ (chokidar 6) and reject malformed `servers[].url` values (`@readme/openapi-parser` 10). ([#4426](https://github.com/kubb-labs/kubb/pull/4426), [`071c883`](https://github.com/kubb-labs/kubb/commit/071c883d9be752f277788069a4645ba7a3f58dfa))

#### Bug Fixes

- Locate warning code frames in JSON specs without re-parsing. ([#4423](https://github.com/kubb-labs/kubb/pull/4423), [`6287bcd`](https://github.com/kubb-labs/kubb/commit/6287bcd140409af7df2195fc2ea036fa58f3989f))
- Validate the spec in a worker thread during generation. ([#4421](https://github.com/kubb-labs/kubb/pull/4421), [`c1f4d81`](https://github.com/kubb-labs/kubb/commit/c1f4d81ca27fed6e4b814f548baadba1616babda))

### @kubb/ast

#### Bug Fixes

- AST nodes and diagnostics point at the spec key they came from, with a new `pointer` prop on `File.Source`. ([#4424](https://github.com/kubb-labs/kubb/pull/4424), [`a0a7cad`](https://github.com/kubb-labs/kubb/commit/a0a7cad1c85aab84a3f59cfe46e142cff3676d07))
- Speed up generation by 8 to 20% on large specs, with the same output. ([#4415](https://github.com/kubb-labs/kubb/pull/4415), [`6d826d1`](https://github.com/kubb-labs/kubb/commit/6d826d17293a3824b333e6482c7ec6edc59146de))

### @kubb/core

#### Bug Fixes

- Drop `unstorage` and `lru-cache`; `kubbStorage` now only has `getItem`, `setItem` and `removeItem`. ([#4418](https://github.com/kubb-labs/kubb/pull/4418), [`78bada1`](https://github.com/kubb-labs/kubb/commit/78bada1b0fbfc615032d6e45655e64fe687dd93d))

### @kubb/mcp

#### Bug Fixes

- Validate tool input with `valibot` instead of `zod`. ([#4417](https://github.com/kubb-labs/kubb/pull/4417), [`2d0fc76`](https://github.com/kubb-labs/kubb/commit/2d0fc764902117179cf3347c608b53cb8b20fc19))

### @kubb/parser-ts

#### Features

- Drop the TypeScript compiler dependency; printing compiler nodes is deprecated and needs `typescript` installed. ([#4416](https://github.com/kubb-labs/kubb/pull/4416), [`df8fc0b`](https://github.com/kubb-labs/kubb/commit/df8fc0b54d680860230c084dddd9e67ce6e890e3))

### @kubb/studio

#### Bug Fixes

- Make `tsdown` an optional peer; `kubb studio snapshot` needs it installed. ([#4419](https://github.com/kubb-labs/kubb/pull/4419), [`9cbfdfd`](https://github.com/kubb-labs/kubb/commit/9cbfdfd82147bb6dd2e688d4fc66789b8d40f4e5))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.8 — Oct 23, 2026

### @kubb/ast

#### Bug Fixes

- Support parameters described with `content` instead of `schema`. The parameter type now comes from the schema of its media type instead of `unknown`, and the new `ParameterNode.contentType` field holds that media type, such as `application/json`, so clients can JSON-encode the value. ([#4413](https://github.com/kubb-labs/kubb/pull/4413), [`1b0c70e`](https://github.com/kubb-labs/kubb/commit/1b0c70e16edf0cdac822403391501830eaae878a))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.7 — Oct 23, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Emit schemas declared in nested `$defs` and `definitions` blocks, and resolve references to their generated schema names. ([#4401](https://github.com/kubb-labs/kubb/pull/4401), [`c30d952`](https://github.com/kubb-labs/kubb/commit/c30d952a231196e841add0db49cd3bd4777b9277))
- Map `iri`, `iri-reference`, `base64url`, `jwt`, `ulid`, `iban` and `duration` to a `string` node, so they no longer raise `KUBB_UNSUPPORTED_FORMAT`. Their generated output is unchanged. A numeric schema with one of these formats, such as `type: integer, format: duration`, keeps its declared type. ([#4412](https://github.com/kubb-labs/kubb/pull/4412), [`9e12356`](https://github.com/kubb-labs/kubb/commit/9e12356afcc19c2e0ffcdb5de9edeb9ac222cad8))
- Map `format: uri-reference`, `hostname` and `idn-hostname` to a `string` node instead of `url`. `plugin-zod` now prints `z.string()` for them, so relative references such as `/media/picture.jpg` and bare host names such as `example.com` pass validation. The node keeps its `format`, `minLength`, `maxLength` and `pattern`. ([#4410](https://github.com/kubb-labs/kubb/pull/4410), [`d5b2a1b`](https://github.com/kubb-labs/kubb/commit/d5b2a1b0876f8ded76d322798e57486828bf605a))

### unplugin-kubb

#### Bug Fixes

- Resolve a config's `root` from the folder of `kubb.config.ts`, so the CLI, the bundler, the MCP server and `openapi-import` read the same paths wherever they run.
  
  - Default `root` to the config's folder, or the folder above `.config/` and `configs/`, instead of `process.cwd()`. `defineConfig` no longer fills it in.
  - Pick a config for a `*.openapi.yaml` import only when its `input` is that spec, or when it has no `input`. A config written for another spec, such as one in a parent folder, no longer applies.
  - Fail an import that no config fits with `No Kubb config applies to <spec>`, including under webpack and Rspack, which hung on import errors before. ([#4409](https://github.com/kubb-labs/kubb/pull/4409), [`c2139bc`](https://github.com/kubb-labs/kubb/commit/c2139bcca57c451d07bcf112c6fce6b736f8d339))

### Contributors

Thanks to everyone who contributed to this release:

[@jay23606](https://github.com/jay23606), [@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.6 — Oct 23, 2026

### unplugin-kubb

#### Bug Fixes

- Import a `*.openapi.yaml` spec to get the output of every plugin in your config as one module. `kubb()` without a `config` option loads `kubb.config.ts`. ([#4402](https://github.com/kubb-labs/kubb/pull/4402), [`01cf778`](https://github.com/kubb-labs/kubb/commit/01cf778e28806e7b9f80b4c436d866c766ea7103))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.5 — Oct 22, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Parse JSON and YAML specs with `js-yaml` before falling back to `yaml`, for inline and file inputs alike. Loading a 1.4 MB YAML spec drops from about 470 ms to 105 ms, and an inline 1.9 MB JSON spec from about 700 ms to 50 ms. `js-yaml` runs with its core schema, so timestamps stay strings and `<<` stays a plain key, as with `yaml`'s YAML 1.2 defaults. A spec that fails to parse still reports the `yaml` error with its line and column.
  
  JSON specs no longer go through `JSON.parse`, which kept the last of two duplicate keys. A JSON spec with a duplicate key, for example the same path twice, now fails with `KUBB_INVALID_DOCUMENT`, as a YAML spec does. ([#4398](https://github.com/kubb-labs/kubb/pull/4398), [`71f48a4`](https://github.com/kubb-labs/kubb/commit/71f48a4448ba3b71f692b5db5d0b06f9d7e3eda4))
- Speed up `locate` when a caller passes the same spec content as a new string. Diagnostics and editor tools that map many JSON pointers for one spec now compare the spec text once instead of on every call. On a 1.9 MB spec, 6,676 lookups drop from 4.6 s to 0.5 s. ([#4394](https://github.com/kubb-labs/kubb/pull/4394), [`5f712fb`](https://github.com/kubb-labs/kubb/commit/5f712fbddcb9c66a61e2e0f27b54465e8122c65c))
- Cache the results of `camelCase` and `pascalCase`. A build resolves the same names many times, about 47,000 calls for a spec with 1,000 schemas, and each call ran four regular expressions. The cache holds up to 10,000 entries and then starts over. ([#4399](https://github.com/kubb-labs/kubb/pull/4399), [`d2d20fc`](https://github.com/kubb-labs/kubb/commit/d2d20fc97deeb1c586c46107b8d5a48b9cbaf7aa))

### @kubb/ast

#### Bug Fixes

- Speed up builds that write many schemas into one file (`output.mode: 'file'`). Generator results for a file are now merged once when the files are read, not re-normalized on every schema. On a 1.9 MB spec with `@kubb/plugin-ts` writing a single file, the build drops from 3.3 s to 2.3 s and allocates about 600 MB less.
  
  Named imports in such a file can come out in a different order, sorted by the fragments' names instead of following generation order. The imported names stay the same.
  
  `createFile` now checks which imports are used against the sources it keeps, so an import used only by a duplicate source it drops is left out. ([#4396](https://github.com/kubb-labs/kubb/pull/4396), [`df9f3ab`](https://github.com/kubb-labs/kubb/commit/df9f3ab84dedd9ab976942ee95d2969ac0b669dd))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.4 — Oct 22, 2026

### @kubb/studio

#### Bug Fixes

- Studio can read and edit the root `output` options of a config entry: `barrel`, `format`, `lint`, `clean`, and `defaultBanner`. The agent checks each value against the type the option takes.
  
  - The connect payload reports them as `outputOptions` on each entry, and the config file view as `output`.
  - A generation takes `output` overrides.
  - Two new config edits, `set-output` and `remove-output`, write inside `output` in `kubb.config.ts`.
  - Every other `output` member, `path` and `postGenerate` among them, stays with the config file. The agent never sends it to Studio, ignores it in overrides, and refuses edits to it. ([#4390](https://github.com/kubb-labs/kubb/pull/4390), [`baea3fe`](https://github.com/kubb-labs/kubb/commit/baea3fefca95028794ed85b310c9aca7cf81b2ee))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.3 — Oct 22, 2026

### @kubb/core

#### Bug Fixes

- `checkoutGitInput` takes an `authorization` option, a one-line header value that git sends to the input's origin for that fetch only, through `GIT_CONFIG_*` variables added after the host's own. `GenerateInput` gains an optional `gitAuth: { authorization }` field that carries it. Studio uses it to send a short-lived header for a private repository to a managed agent, so no credential sits in the input URL or the container. A failed git checkout on a managed agent now keeps the `KUBB_GIT_INPUT_FAILED` code, so Studio can tell it apart from a failed generation, and an agent that predates the field ignores it. ([#4384](https://github.com/kubb-labs/kubb/pull/4384), [`3d852a9`](https://github.com/kubb-labs/kubb/commit/3d852a9dda33c34cbc6720a749eddeab4c8aadbf))

### @kubb/studio

#### Bug Fixes

- Studio can save the spec it sends as the agent's input, behind the new `--allow-save-input` permission, which is off by default. A pasted document goes to `openapi.yaml` (or `openapi.json`) in the project, and `input` in `kubb.config.ts` points to it, a URL, or a git file. It needs `--allow-config-edit` too. `@kubb/studio/protocol` now exports `ConfigEditOperation`, which names each config edit operation. ([#4385](https://github.com/kubb-labs/kubb/pull/4385), [`9ad2ef6`](https://github.com/kubb-labs/kubb/commit/9ad2ef6b725a7995e0dda3cb4d5e501f84b60ef4))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.2 — Oct 22, 2026

### @kubb/studio

#### Bug Fixes

- Studio can install and update registry extensions through the agent, behind the new `--allow-install` and `--allow-update` permissions. `kubb add` exits with code 1 when it cannot write the plugin into `kubb.config.ts`, and `kubb update --yes` installs a major when you name it. ([#4382](https://github.com/kubb-labs/kubb/pull/4382), [`2dc1d18`](https://github.com/kubb-labs/kubb/commit/2dc1d18d2c4efab16e6a53fedd15e085046abc39))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.1 — Oct 22, 2026

### @kubb/core

#### Bug Fixes

- `checkoutGitInput` takes a `publicOnly` option. It accepts an https repository on public addresses only, connects to the addresses it checked, and refuses a redirect. Core also exports `isPublicAddress`. ([#4381](https://github.com/kubb-labs/kubb/pull/4381), [`4e0311b`](https://github.com/kubb-labs/kubb/commit/4e0311bec1b2c379f43a6a6280498741d0dc46dc))

### @kubb/studio

#### Bug Fixes

- A managed agent now generates from a spec that Studio sends: the document itself, a URL, or a `git+<repo>#<ref>:<path>` file. It fetches a URL and a git repository from public addresses only, and it refuses a file path. A sandbox still takes the document only. ([#4379](https://github.com/kubb-labs/kubb/pull/4379), [`fdb25b8`](https://github.com/kubb-labs/kubb/commit/fdb25b831fbf307adb67ab7ef4080e049677c0d4))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.0 — Oct 21, 2026

### @kubb/cli

#### Features

- `kubb generate --watch` follows a local `input` file only and no longer polls a URL `input`. A URL or git input is generated once, with a warning, so rerun Kubb after the remote spec changes. ([#4375](https://github.com/kubb-labs/kubb/pull/4375), [`39f6950`](https://github.com/kubb-labs/kubb/commit/39f695096ee5a0f952cf12a31242886f0cbee236))

### @kubb/core

#### Features

- `input` reads a spec from a git repository. Write it as `git+<repo>#<ref>:<path>`, where `<ref>` is an optional branch, tag, or full commit SHA. Kubb runs a shallow `git fetch` into a temporary folder, so any host works, a private repository uses your git credentials, and relative `$ref` files resolve. `kubb validate` accepts the same form.
  
  ```ts
  export default defineConfig({
    input: 'git+https://github.com/org/api.git#v2:specs/openapi.yaml',
  })
  ```
  
  A failed fetch reports `KUBB_GIT_INPUT_FAILED`. ([#4375](https://github.com/kubb-labs/kubb/pull/4375), [`39f6950`](https://github.com/kubb-labs/kubb/commit/39f695096ee5a0f952cf12a31242886f0cbee236))

### @kubb/parser-ts

#### Bug Fixes

- Load the compiler API from `@typescript/typescript6`, so `print` keeps working next to TypeScript 7, which no longer exports it. Custom printers that build compiler nodes import `ts` from `@typescript/typescript6`. ([#4370](https://github.com/kubb-labs/kubb/pull/4370), [`b3bc95a`](https://github.com/kubb-labs/kubb/commit/b3bc95a4af3b94cfa2aa2ea282572663904eeebf))
  
  ```diff
  - import ts from 'typescript'
  + import ts from '@typescript/typescript6'
  ```

### kubb

#### Bug Fixes

- `defineConfig` now reports unknown config keys, such as a misspelled `output.clean`. Values returned from a callback or a Promise are not checked by TypeScript; add `satisfies UserConfig` there. ([#4376](https://github.com/kubb-labs/kubb/pull/4376), [`14cf395`](https://github.com/kubb-labs/kubb/commit/14cf39552290c6de296d2e9f6e3ab2d38d54a143))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.6 — Oct 20, 2026

### @kubb/studio

#### Bug Fixes

- Report every entry of a `defineConfig([...])` array to Studio in the connect payload (`config.configs`), each with its own current disk output, and generate from the entry Studio names through `config.config`, by position or by `name`. The `loadConfig` option of `connectAgent` is now `loadConfigs` and returns every entry; `kubb studio` passes them all. ([#4368](https://github.com/kubb-labs/kubb/pull/4368), [`4ce590f`](https://github.com/kubb-labs/kubb/commit/4ce590fed37e2d5fef08c43778bc95eb81a0bd87))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.5 — Oct 20, 2026

### @kubb/cli

#### Bug Fixes

- Rework the terminal output of every command.
  
  - `kubb generate` opens with the mascot and shows live progress: spec counts, a bar per plugin, each file as it is written, and the hook commands. The summary leads with the outcome and counts added, modified, deleted and unchanged files. Spec diagnostics show `file:line:column` with a code frame.
  - `--dry-run` lists what would change on disk. `--watch` says what each rebuild changed; `r` rebuilds, `q` quits.
  - `kubb add` previews packages, required plugins and config lines before asking. `kubb update` shows each bump, leaves majors unselected, asks before regenerating; `--dry-run` replaces `--check`. `kubb init` finds specs, previews the config, adds a `generate` script and runs once; `--plugins` takes short names. Installs stream the package manager output under their step and clear it on success.
  - `kubb studio` pairs with a code and countdown, asks permissions once, logs each job on one line with its requester, and `b` backgrounds the session. `status` and `snapshot` print one short table.
  - Only long-running or interactive commands draw the mascot. ([#4355](https://github.com/kubb-labs/kubb/pull/4355), [`ab92f73`](https://github.com/kubb-labs/kubb/commit/ab92f731ae17f06cd08fc587948ef159780b4bca))

### @kubb/core

#### Bug Fixes

- Make Kubb Studio generate the same code from editor drafts as from the saved `kubb.config.ts`.
  
  - Keep an adapter's raw options on `adapter.options`, so derived defaults like `emptySchemaType` follow a changed `unknownType`.
  - Accept removing an option the config does not set.
  - Report diagnostics from plugins that load their own `@kubb/core` copy.
  - Fix the `reading 'split'` crash for an SDK class with `group: path`.
  - Comment a plugin out of a one-line `plugins` array. ([#4364](https://github.com/kubb-labs/kubb/pull/4364), [`ea90ed4`](https://github.com/kubb-labs/kubb/commit/ea90ed412622feb138f174b359b203010bebed0d))
- Report more per run: `kubb:build:start` carries `nodeCounts`, `kubb:files:processing:update` fires per written file, `kubb:files:processing:end` lists `unchanged` paths, and `Report` gains `filesUnchanged`. `Diagnostics.format` takes a `position`; adapters can implement `locate`, which the OpenAPI adapter does for YAML and JSON pointers. `kubb validate` uses the configured adapters. Diagnostic codes no longer wrap mid-word. ([#4355](https://github.com/kubb-labs/kubb/pull/4355), [`ab92f73`](https://github.com/kubb-labs/kubb/commit/ab92f731ae17f06cd08fc587948ef159780b4bca))

### @kubb/studio

#### Bug Fixes

- Accept `requestedBy` on `startGeneration` and `saveConfig`, matching what Kubb Studio sends, and name that Studio user in the agent's command log. ([#4362](https://github.com/kubb-labs/kubb/pull/4362), [`ddfa6de`](https://github.com/kubb-labs/kubb/commit/ddfa6de6e536d0aff2219aa7bcb3f34c773e67ba))
- Export `applyConfigEdits`. `GenerateInput` and `SaveConfigInput` take `requestedBy`, carried by `studio:command` with `failed`. `PublishedSnapshot` gains `number` and `webUrl`. ([#4355](https://github.com/kubb-labs/kubb/pull/4355), [`ab92f73`](https://github.com/kubb-labs/kubb/commit/ab92f731ae17f06cd08fc587948ef159780b4bca))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.4 — Oct 20, 2026

### @kubb/studio

#### Bug Fixes

- Keep Studio output on disk and make existing output available for review before generating.
  
  - Return an immutable output ID and content hashes on connect.
  - Stage generation on disk when project writes are disabled.
  - Remove `ReadFilesInput.jobType`, `ReadFilesInput.source`, `ReadDiffInput.base.source`, `FileSource`, and the pre-run disk comparison.
  - Preserve cached file bytes exactly, including whitespace and empty files.
  - Reuse unchanged initial output across reconnects and keep its retention budget separate from generated runs.
  
  ```diff
  - { jobId, jobType: 'generation', source: 'output', paths }
  + { jobId, paths }
  ```
  
  Upgrade Studio and its agents together. Read files with `{ jobId, paths }` and compare output sets with `{ jobId, path, base: { jobId }, limit }`. ([#4360](https://github.com/kubb-labs/kubb/pull/4360), [`c2c1edd`](https://github.com/kubb-labs/kubb/commit/c2c1edd53d44413ea4133f121f25f033bd44d144))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.3 — Oct 19, 2026

### @kubb/studio

#### Bug Fixes

- List existing output files when connecting an agent with read permission, then use `jobId` and `jobType` to read generation or disk contents on demand. ([#4358](https://github.com/kubb-labs/kubb/pull/4358), [`8d7d096`](https://github.com/kubb-labs/kubb/commit/8d7d0965d152dbcbf3641cfe165ee3ece6276949))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.2 — Oct 19, 2026

### @kubb/studio

#### Bug Fixes

- Include existing output files when connecting an agent with read permission, so Studio can browse them before generating. ([#4356](https://github.com/kubb-labs/kubb/pull/4356), [`4da12e0`](https://github.com/kubb-labs/kubb/commit/4da12e0cbb20503eed3404f84919e1b88b3a86ea))
- Refuse a Studio output path, also in `override`, that resolves outside the config's output folder, unless `kubb.config.ts` sets that path itself. The agent reports `KUBB_PATH_TRAVERSAL` and writes nothing. ([#4353](https://github.com/kubb-labs/kubb/pull/4353), [`04591b4`](https://github.com/kubb-labs/kubb/commit/04591b4b99b55d554348421c5ba411aa2dabe685))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.1 — Oct 18, 2026

### @kubb/cli

#### Bug Fixes

- Open `kubb generate` with the Kubb mascot, a kid in an orange hoodie drawn as pixel art, who blinks and looks around once, then rests while the config loads.
  
  - Draws the mascot in fixed 256-color codes, so terminal themes no longer recolor it.
  - Keeps the plain `Kubb CLI vX` line in CI, for AI agents, and in terminals that are too narrow or lack 256 colors. ([#4350](https://github.com/kubb-labs/kubb/pull/4350), [`d51812f`](https://github.com/kubb-labs/kubb/commit/d51812f1d34c25838f8a2a4cab3b189fd32a6bfb))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.0 — Oct 16, 2026

### @kubb/core

#### Features

- Filter operations by vendor extension. `include`, `exclude`, and `override` accept `{ type: 'extension', key: 'x-…', value? }`, which matches `OperationNode.extensions`: the key must be present and, when `value` is given, strictly equal to it. Schemas are not matched, like `tag`. ([#4316](https://github.com/kubb-labs/kubb/pull/4316), [`2fbd3b5`](https://github.com/kubb-labs/kubb/commit/2fbd3b5fab86c07cce73be6ff5fac1dc62ff9310))

### Contributors

Thanks to everyone who contributed to this release:

[@mohammad-naji7](https://github.com/mohammad-naji7)

## v5.10.4 — Oct 15, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Keep function and class names in the CommonJS build, as the ESM build already does. Two builds wrote `.cjs` files to the same folder, so a published package could ship the copy without names. ([#4340](https://github.com/kubb-labs/kubb/pull/4340), [`3a10f90`](https://github.com/kubb-labs/kubb/commit/3a10f90d98870bcf12c8880dd3fcdedbd93af0f6))
- Require Node.js 22.12 or higher. `unplugin-kubb`, the bundler integrations in `kubb` (`kubb/vite`, `kubb/webpack`, and the others), and the test helpers (`@kubb/core/mocks`, `@kubb/kit/testing`, `kubb/kit/testing`) now ship as ES modules only. From CommonJS, read the plugin from `.default`: `require('unplugin-kubb/vite').default`. ([#4343](https://github.com/kubb-labs/kubb/pull/4343), [`216ba2b`](https://github.com/kubb-labs/kubb/commit/216ba2bc737120a1732c620622b693ae1224a4d5))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.10.3 — Oct 15, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Ship separate CommonJS type declarations, so `require` consumers get correct types under `moduleResolution: node16` and `nodenext`.
  
  - Points the `require` condition at new `.d.cts` files. It used to reuse the ESM `.d.ts`, which TypeScript then read as ESM.
  - Removes the untyped `rolldown-runtime` import from the published declarations, which failed under `skipLibCheck: false`.
  - Adds `typesVersions` for the `kubb`, `@kubb/kit/testing`, and `@kubb/studio/protocol` subpaths, so `moduleResolution: node10` finds them.
  - Declares `vitest` as an optional peer of `@kubb/core`, `@kubb/kit`, and `kubb`, so `@kubb/core/mocks` and `@kubb/kit/testing` resolve under strict installers. ([#4337](https://github.com/kubb-labs/kubb/pull/4337), [`7603e7f`](https://github.com/kubb-labs/kubb/commit/7603e7ff7287ddf1c3752c28c4dca01867a91b68))

### @kubb/studio

#### Bug Fixes

- Diff large generated files in under a second instead of failing with "The two versions differ too much to diff". `readDiff` pages now include `stats` for the whole diff and end on hunk boundaries. ([#4336](https://github.com/kubb-labs/kubb/pull/4336), [`a9e0e3a`](https://github.com/kubb-labs/kubb/commit/a9e0e3a4b367b753a2689a516e1ba61193cd617c))
- Send generation events to Studio while the run is in progress. Plugins that render in memory never gave the event loop a turn, so the agent sent every event at once when the run ended and the Run panel in Studio only updated at the end. The agent now yields after each step event. ([#4338](https://github.com/kubb-labs/kubb/pull/4338), [`41602fb`](https://github.com/kubb-labs/kubb/commit/41602fb4ef4533385cbc247d0b47b15ce06e7ada))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.10.2 — Oct 15, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Declare `@kubb/core` as a dependency and import `defineExtension` from it. The published types of `adapterOas` and `pluginBarrel` import `@kubb/core`, so they failed to resolve under pnpm and other strict installers. ([#4332](https://github.com/kubb-labs/kubb/pull/4332), [`0af2fc3`](https://github.com/kubb-labs/kubb/commit/0af2fc327a7cfba8a21aee21e98a53aa1c0d9a64))

### @kubb/core

#### Bug Fixes

- Diagnostics now say why a build failed and how to fix it, in a terminal layout for people and a plain layout for AI agents, CI, and `--reporter json`. A plugin listed twice in `plugins` now fails. ([#4329](https://github.com/kubb-labs/kubb/pull/4329), [`7d28d16`](https://github.com/kubb-labs/kubb/commit/7d28d163c9e83e8927ce361766f70bcb6f517d53))

### @kubb/studio

#### Bug Fixes

- Report the editable parts of an object option that also holds code. For `output: { path: './gen', banner: () => '' }`, the plugin view now carries `value: { path: './gen' }` and `locked: [['banner']]`, so Studio can edit `output.path` and keep `banner` as it is. Options that are entirely literal or entirely code report the same as before. ([#4330](https://github.com/kubb-labs/kubb/pull/4330), [`49c829e`](https://github.com/kubb-labs/kubb/commit/49c829eb8901beebb452cba5de420e051b57da0c))
- Add `readDiff` to the agent, so Studio can show the diff of a large generated file without downloading it whole. The agent compares the file between two kept sets and returns only the changed lines with three lines of context, one page at a time. Studio reads more pages as you scroll. Reading a diff needs the same `--allow-read` permission as reading files.
  
  Breaking: `@kubb/studio/protocol` now exports const enums instead of loose constants. Replace `GENERATION_GONE_MESSAGE`, `READ_NOT_ALLOWED_MESSAGE`, `READ_AST_NOT_ALLOWED_MESSAGE`, and `NO_INPUT_MESSAGE` with `AgentMessage.GENERATION_GONE`, `AgentMessage.READ_NOT_ALLOWED`, `AgentMessage.READ_AST_NOT_ALLOWED`, and `AgentMessage.NO_INPUT`. `FileSource` and the new `AgentPermission` are const enums too, such as `FileSource.DISK` and `AgentPermission.READ`. ([#4333](https://github.com/kubb-labs/kubb/pull/4333), [`329f2a0`](https://github.com/kubb-labs/kubb/commit/329f2a034a72ebd65e3fab2796736ddd0da3ebf1))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.10.1 — Oct 15, 2026

### @kubb/cli

#### Bug Fixes

- Telemetry now shows who ran a command. `kubb.tty` is `true` when a terminal is attached to stdin, which usually means a person typed the command. `kubb mcp` also reports the name of the MCP client that connected, such as `claude-code` or `cursor-vscode`, and sends its event when that client connects instead of at server start. `startServer` in `@kubb/mcp` now returns the server. ([#4325](https://github.com/kubb-labs/kubb/pull/4325), [`d648107`](https://github.com/kubb-labs/kubb/commit/d6481071a518e79fd9ad240d8d04df5f9af89619))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.10.0 — Oct 15, 2026

### @kubb/adapter-oas

#### Features

- Keep server variables on `InputMeta.servers`. `InputServer` gains an optional `variables` field with the source URL template's variables, copied as-is next to the resolved `url`, so a consumer can tell a templated server from a literal one. It is absent when the server declares no variables. ([#4315](https://github.com/kubb-labs/kubb/pull/4315), [`ca30312`](https://github.com/kubb-labs/kubb/commit/ca30312db27754b9fb5c6297822854739ae9c70c))

#### Bug Fixes

- Carry vendor extensions on the AST. `OperationNode` and `InputMeta` gain an optional `extensions` bag with every `x-*` key copied as-is, set only when the source has one. The OAS adapter fills it from the operation object and the document root, so plugins can read keys like `x-org-ignore` without walking the raw document. Path-level extensions are not copied. ([#4311](https://github.com/kubb-labs/kubb/pull/4311), [`331f7d5`](https://github.com/kubb-labs/kubb/commit/331f7d55b54bc5130f7b5ffb310ba92133e3a7b7))

### @kubb/cli

#### Bug Fixes

- Remove `KUBB_AGENT_TOKEN` from `kubb studio`. The CLI now connects only through a paired machine, and in CI you run `kubb studio snapshot` with `KUBB_TOKEN` instead. ([#4317](https://github.com/kubb-labs/kubb/pull/4317), [`c764393`](https://github.com/kubb-labs/kubb/commit/c7643930c0af2b2d8bc9d386cdd8285fd6d65655))

### @kubb/studio

#### Features

- Add a separate `allowReadAst` permission (`--allow-read-ast`) for reading the parsed spec. `allowRead` now covers only generated files, so projects that granted `allowRead` before are asked once more about the spec. ([#4320](https://github.com/kubb-labs/kubb/pull/4320), [`240c37f`](https://github.com/kubb-labs/kubb/commit/240c37f7d4886c2238cf81c32f467996cafc437c))

### Contributors

Thanks to everyone who contributed to this release:

[@mohammad-naji7](https://github.com/mohammad-naji7), [@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.6 — Oct 15, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Keep `allowReserved` on parameters. `ParameterNode` gains an optional `allowReserved` flag, and the OAS adapter copies it from the source parameter like `style` and `explode`, so plugins can read the flag and pass it to the runtime. ([#4304](https://github.com/kubb-labs/kubb/pull/4304), [`2cd7104`](https://github.com/kubb-labs/kubb/commit/2cd710490839094d8bde22034d1639792f432da0))

### @kubb/ast

#### Bug Fixes

- Keep the JSON Schema `not` keyword instead of dropping it. `@kubb/ast` gains a `not` schema node with one member, and `@kubb/adapter-oas` parses `{ type: string, not: X }` as `intersection[string, not[X]]`. A printer that cannot express negation returns `null` for the `not` node, so TypeScript output does not change. ([#4308](https://github.com/kubb-labs/kubb/pull/4308), [`fb0a79c`](https://github.com/kubb-labs/kubb/commit/fb0a79cf74484f8b3781d08f32bb402f6d64c8f1))
  
  ```ts
  // Username: { type: string, minLength: 3, not: { $ref: '#/components/schemas/ReservedName' } }
  { type: 'intersection', members: [{ type: 'string', min: 3 }, { type: 'not', members: [{ type: 'ref', ref: '#/components/schemas/ReservedName' }] }] }
  ```
- Keep every `Heading`, `Paragraph`, `List`, `Callout`, and `Frontmatter` in a markdown file. Each one used to share a source name, so a file kept only the first of each kind. An unnamed source now only drops when the same node is added twice, so a file can repeat a paragraph or a table. ([#4302](https://github.com/kubb-labs/kubb/pull/4302), [`919f982`](https://github.com/kubb-labs/kubb/commit/919f9828a8dc829c8292d7ad2188f8aa634cdf89))

### Contributors

Thanks to everyone who contributed to this release:

[@mohammad-naji7](https://github.com/mohammad-naji7), [@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.5 — Oct 15, 2026

### @kubb/studio

#### Bug Fixes

- Agents granted `--allow-read` keep the Kubb AST (`InputNode`) of each generation and return it through the new `readInput` call, so Kubb Studio can describe your API in the names Kubb generates. The permission prompt now mentions the parsed spec.
  
  `InputMeta` gains `servers` and `securitySchemes`: every server and authentication scheme the spec declares. `@kubb/adapter-oas` fills both, also for Swagger 2.0 documents. ([#4300](https://github.com/kubb-labs/kubb/pull/4300), [`5d06382`](https://github.com/kubb-labs/kubb/commit/5d063829017be5e9d53e0682996c4217773c3c5e))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.4 — Oct 14, 2026

### @kubb/adapter-oas

#### Bug Fixes

- `datetime` schema nodes always set both `offset` and `local`, and circular schemas are found through the shared `@kubb/ast` graph. ([#4293](https://github.com/kubb-labs/kubb/pull/4293), [`d5bca28`](https://github.com/kubb-labs/kubb/commit/d5bca28594a6df117b98fb902397c670fd6008d6))

### @kubb/ast

#### Bug Fixes

- Trim the AST package to the nodes and helpers that are used.
  
  - Remove `OutputNode`, `createOutput` and the `output` visitor key.
  - Remove `ast.factory.update` and the `InferSchemaNode` helper types. `createSchema` now returns `SchemaNodeByType[type]`.
  - Replace `Ipv4SchemaNode` and `Ipv6SchemaNode` with `'ipv4' | 'ipv6'` in `ScalarSchemaType`.
  - Remove the `@kubb/ast/types` subpath. Import types from `@kubb/ast`.
  - Add `ast.refName(ref)` to read the last segment of a `$ref`. ([#4293](https://github.com/kubb-labs/kubb/pull/4293), [`d5bca28`](https://github.com/kubb-labs/kubb/commit/d5bca28594a6df117b98fb902397c670fd6008d6))

### @kubb/cli

#### Bug Fixes

- Load the config with one loader and drop the `unconfig` dependency. Config discovery is unchanged. The banner uses terminal palette colors, and `kubb studio logout` and `kubb studio status` no longer accept connect flags they ignored. ([#4293](https://github.com/kubb-labs/kubb/pull/4293), [`d5bca28`](https://github.com/kubb-labs/kubb/commit/d5bca28594a6df117b98fb902397c670fd6008d6))

### @kubb/core

#### Bug Fixes

- Remove unused core surface so plugins build on a smaller API. ([#4293](https://github.com/kubb-labs/kubb/pull/4293), [`d5bca28`](https://github.com/kubb-labs/kubb/commit/d5bca28594a6df117b98fb902397c670fd6008d6))
  
  - Remove `Storage.existsItem`, `Reporter[Symbol.dispose]`, `FileManagerHooks` and `FileManager#hooks`. `FileManager.write()` now emits `kubb:files:processing:*` on the kubb hooks it receives.
  - `createAdapter`, `defineParser` and `definePlugin` accept only the definition object. The factory-function form and the parser `setup` alias are gone. Use `defineExtension`.
  - `Hookable` no longer wraps `EventEmitter`, and `setMaxListeners` is a no-op.
  - Remove `applyConfigDefaults`. The `defineConfig` defaults live in `unplugin-kubb` as `applyDefaults`.
  - Macros run through `@kubb/ast` `applyMacros` instead of a per-plugin transform cache. Output is unchanged.
  
  ```typescript
  // Before
  const plugin = definePlugin(() => ({ meta: { name: 'x' }, hooks: {} }))
  
  // After
  const plugin = defineExtension({ kind: 'plugin', meta: { name: 'x' }, setup() {} })
  ```

### @kubb/kit

#### Bug Fixes

- `Url.toGroupedTemplateString` uses dot access for path parameters named like reserved words. ([#4293](https://github.com/kubb-labs/kubb/pull/4293), [`d5bca28`](https://github.com/kubb-labs/kubb/commit/d5bca28594a6df117b98fb902397c670fd6008d6))
  
  ```typescript
  // Before
  const before = `/pets/${path['class']}`
  
  // After
  const after = `/pets/${path.class}`
  ```

### @kubb/mcp

#### Bug Fixes

- Find the config the way `kubb generate` does and hand plugin installs to `kubb add`.
  
  - `generate` searches `.kubbrc`, `kubb.config.*`, `.config/`, `configs/` and parent folders, and replies with errors, warnings and diagnostics only.
  - `init` no longer takes `plugins`. It tells the agent to run `kubb add <id> --yes`. ([#4293](https://github.com/kubb-labs/kubb/pull/4293), [`d5bca28`](https://github.com/kubb-labs/kubb/commit/d5bca28594a6df117b98fb902397c670fd6008d6))

### @kubb/parser-md

#### Bug Fixes

- `parserMd().print` takes markdown strings and joins them with blank lines. Frontmatter comes from `file.meta.frontmatter`. ([#4293](https://github.com/kubb-labs/kubb/pull/4293), [`d5bca28`](https://github.com/kubb-labs/kubb/commit/d5bca28594a6df117b98fb902397c670fd6008d6))

### @kubb/parser-ts

#### Bug Fixes

- `parserTsx` lives next to `parserTs` and the package no longer bundles internal path helpers. No API change. ([#4293](https://github.com/kubb-labs/kubb/pull/4293), [`d5bca28`](https://github.com/kubb-labs/kubb/commit/d5bca28594a6df117b98fb902397c670fd6008d6))

### @kubb/renderer-jsx

#### Bug Fixes

- Export types from the package root and derive component props from the AST nodes.
  
  - Remove the `@kubb/renderer-jsx/types` subpath. `KubbReactNode`, `KubbReactElement`, `Key` and `JSDoc` are exported from the root.
  - `Const`, `Function`, `Function.Arrow` and `Type` props are the matching `@kubb/ast` node fields.
  - A `generics` array is passed to the node as an array instead of being joined. ([#4293](https://github.com/kubb-labs/kubb/pull/4293), [`d5bca28`](https://github.com/kubb-labs/kubb/commit/d5bca28594a6df117b98fb902397c670fd6008d6))

### @kubb/studio

#### Bug Fixes

- Resolve plugin and adapter factories through one loader and read the config file once per connect. No API change. ([#4293](https://github.com/kubb-labs/kubb/pull/4293), [`7923989`](https://github.com/kubb-labs/kubb/commit/79239890348c8ce92c3fee963d020ba5e5817c81))

### kubb

#### Bug Fixes

- `defineConfig` takes its defaults from `unplugin-kubb` so both entry points agree, and `kubb/jsx` types come from the `@kubb/renderer-jsx` root. ([#4293](https://github.com/kubb-labs/kubb/pull/4293), [`d5bca28`](https://github.com/kubb-labs/kubb/commit/d5bca28594a6df117b98fb902397c670fd6008d6))

### unplugin-kubb

#### Bug Fixes

- Report builds the same way `kubb generate` does and apply the same config defaults.
  
  - Print the `kubb generate` summary after a build instead of one console line per hook.
  - Apply the `defineConfig` defaults (`parserMd`, built-in reporters, `root`) and export them as `applyDefaults`.
  - Remove the `unplugin-kubb/types` and `unplugin-kubb/unpluginFactory` subpaths. `Options` and `unpluginFactory` stay on the package root.
  - Stop re-exporting `BarrelType`. Import it from `kubb` or `@kubb/plugin-barrel`. ([#4293](https://github.com/kubb-labs/kubb/pull/4293), [`d5bca28`](https://github.com/kubb-labs/kubb/commit/d5bca28594a6df117b98fb902397c670fd6008d6))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.3 — Oct 14, 2026

### @kubb/cli

#### Bug Fixes

- `kubb add` without an id asks which plugin, adapter, or parser to add from the registry, with a search on the name, id, kind, and description. `kubb update` shows the kind and the version change of each update and asks which ones to install. ([#4291](https://github.com/kubb-labs/kubb/pull/4291), [`0e1c033`](https://github.com/kubb-labs/kubb/commit/0e1c033d12942682c12393ee0fb40dc6c0be8ee4))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.2 — Oct 13, 2026

### @kubb/core

#### Bug Fixes

- Fix `readInstalledPackages` throwing when `root` is a relative path, which made CI snapshots fail with `The argument 'filename' must be a file URL object, file URL string, or absolute path string`. ([#4288](https://github.com/kubb-labs/kubb/pull/4288), [`705ab2e`](https://github.com/kubb-labs/kubb/commit/705ab2e4d208c2399af26e58e814a8fa987d5fcc))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.1 — Oct 13, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Parse OpenAPI 3.2 `query` operations (the HTTP QUERY method, RFC 10008) instead of dropping them. They become operation nodes with method `QUERY`, so plugins generate types and clients for them, and `HttpMethod` includes `'QUERY'`. ([#4285](https://github.com/kubb-labs/kubb/pull/4285), [`3430612`](https://github.com/kubb-labs/kubb/commit/3430612fa4fcd35933bd493140e6f38a562361f4))

### @kubb/ast

#### Bug Fixes

- Remove `defineNode`, `NodeDef`, `nodeDefs` and the `*Def` objects from `@kubb/ast`. Node factories are plain functions, `createOutput` no longer shares one `files` array between outputs, and `StatusCode` accepts any three-digit HTTP status string. ([#4278](https://github.com/kubb-labs/kubb/pull/4278), [`75c37f3`](https://github.com/kubb-labs/kubb/commit/75c37f34190b41563b259761ab34b5dbf13fec77))

### @kubb/claude-plugin

#### Bug Fixes

- Read plugin dependencies from each plugin's `kubb-extension.json`, so framework plugins get a client plugin. ([#4275](https://github.com/kubb-labs/kubb/pull/4275), [`1814075`](https://github.com/kubb-labs/kubb/commit/1814075f207a44048e700c1faf73423b03e9834d))

### @kubb/cli

#### Bug Fixes

- The `kubb` bins pass `process.argv.slice(2)` to `run`, whose `argv` parameter now takes the command arguments without the executable and script entries. ([#4278](https://github.com/kubb-labs/kubb/pull/4278), [`75c37f3`](https://github.com/kubb-labs/kubb/commit/75c37f34190b41563b259761ab34b5dbf13fec77))
- `kubb init` takes its plugins from the Kubb registry, adds them like `kubb add`, and stops before installing when a plugin's dependencies or client plugin are missing. ([#4275](https://github.com/kubb-labs/kubb/pull/4275), [`1814075`](https://github.com/kubb-labs/kubb/commit/1814075f207a44048e700c1faf73423b03e9834d))

### @kubb/core

#### Bug Fixes

- Report extension crashes with their own diagnostic code and a link to the extension's issue tracker. A plugin crash is now `KUBB_PLUGIN_FAILED` instead of `KUBB_UNKNOWN`, and adapter and parser crashes are the new `KUBB_ADAPTER_FAILED` and `KUBB_PARSER_FAILED`. Set `meta.issues` on an extension and Kubb prints it as a `report:` line under the error, so users report bugs to the extension's maintainers instead of to Kubb. Run with `--verbose` to print the crash's stack trace. ([#4279](https://github.com/kubb-labs/kubb/pull/4279), [`30d7339`](https://github.com/kubb-labs/kubb/commit/30d7339d9d9cb16a079ef844def2a058db26a174))
- Rename `PluginFactoryOptions` to `PluginType`. Remove `KubbDriver.dispatch` (use `driver.fileManager.dispatch`) and `KubbDriver.hasHookGenerators`. The `file` reporter now prints the same summary as the cli reporter, with timings under `## Summary`. ([#4278](https://github.com/kubb-labs/kubb/pull/4278), [`75c37f3`](https://github.com/kubb-labs/kubb/commit/75c37f34190b41563b259761ab34b5dbf13fec77))
- Add `optionalDependencies` to `kubb-extension.json` and reject an unknown `role`. ([#4275](https://github.com/kubb-labs/kubb/pull/4275), [`1814075`](https://github.com/kubb-labs/kubb/commit/1814075f207a44048e700c1faf73423b03e9834d))

### @kubb/kit

#### Bug Fixes

- Rename `PluginFactoryOptions` to `PluginType`. ([#4278](https://github.com/kubb-labs/kubb/pull/4278), [`75c37f3`](https://github.com/kubb-labs/kubb/commit/75c37f34190b41563b259761ab34b5dbf13fec77))
- Remove `Url.toTemplateString` and `Url.toObject`, which no generator used. `Url.toPath` and `Url.toGroupedTemplateString` stay. ([#4278](https://github.com/kubb-labs/kubb/pull/4278), [`75c37f3`](https://github.com/kubb-labs/kubb/commit/75c37f34190b41563b259761ab34b5dbf13fec77))

### @kubb/studio

#### Bug Fixes

- A `set` or `remove` config edit can name the config's `adapter` or one of its `parsers` through `kind`, and `readConfig` reports their factory calls next to the plugins, so Studio can save adapter and parser options to `kubb.config.ts`. ([#4282](https://github.com/kubb-labs/kubb/pull/4282), [`d1f4a8e`](https://github.com/kubb-labs/kubb/commit/d1f4a8e5fa94051c84d7397d4091c3057100c054))
- Report the adapter and the parsers in the connect payload, named like plugins with a JSON copy of their options, and accept parser option overrides in a generate request so Studio can render and edit them from their manifests. ([#4276](https://github.com/kubb-labs/kubb/pull/4276), [`ba3a367`](https://github.com/kubb-labs/kubb/commit/ba3a3672f554847c3b768d01fe93ca0db2cc7434))
- `createSnapshot` declares a third-party plugin by the package that ships its manifest instead of failing with `Missing dependencies: @kubb/plugin-x`. ([#4278](https://github.com/kubb-labs/kubb/pull/4278), [`75c37f3`](https://github.com/kubb-labs/kubb/commit/75c37f34190b41563b259761ab34b5dbf13fec77))
- Drop the unused `importName` field of the `add-plugin` config edit, the `file` field of `SaveResult`, the `InstalledExtensions` export of the package root (now in `@kubb/studio/protocol`), and the `@kubb/core` type re-exports from `@kubb/studio/protocol`. Import those types from `@kubb/core`.
  
  A `null` option value from Studio now unsets the value from `kubb.config.ts` for that generate, so the extension's default applies again. ([#4278](https://github.com/kubb-labs/kubb/pull/4278), [`75c37f3`](https://github.com/kubb-labs/kubb/commit/75c37f34190b41563b259761ab34b5dbf13fec77))

### kubb

#### Bug Fixes

- Remove the "See also" sections from the docs. Each page links what it needs inline. ([#4276](https://github.com/kubb-labs/kubb/pull/4276), [`ba3a367`](https://github.com/kubb-labs/kubb/commit/ba3a3672f554847c3b768d01fe93ca0db2cc7434))

### Contributors

Thanks to everyone who contributed to this release:

[@mohammad-naji7](https://github.com/mohammad-naji7), [@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.0 — Oct 13, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Fix extension docs and registry descriptions that did not match the code, and give each extension page on kubb.dev the same sections: Setup, Options worth knowing, and Example.
  
  - `adapterOas`: without `contentType`, Kubb keeps every media type an operation declares. `integerType` applies only to `int64` and `uint64` schemas. The page also says when the adapter downloads a remote spec or reads files outside the spec's folder.
  - `parserTs`: each `extension` key is the extension of the generated file, so `parserTsx` needs its own `.tsx` key.
  - `parserMd`: the frontmatter example no longer adds a second `# API Reference` H1.
  - `pluginBarrel`: generator plugins write their own barrels, and the root barrel is written only when `output.barrel` is set. `pluginBarrel()` takes no arguments, and the README no longer shows `type: 'named'` or `'propagate'`. ([#4268](https://github.com/kubb-labs/kubb/pull/4268), [`5fc79da`](https://github.com/kubb-labs/kubb/commit/5fc79da61733edd9add6639db077e2494ee7ce67))

### @kubb/cli

#### Features

- Install, update, and list reviewed plugins, adapters, and parsers from the Kubb registry at `https://kubb.dev/registry`. Registry support landed across 5.8.1 to 5.8.4 and is stable from this release. ([#4271](https://github.com/kubb-labs/kubb/pull/4271), [`329b478`](https://github.com/kubb-labs/kubb/commit/329b478aeebc9fb416615b4f3012e2d24ec15b38))
  
  - `kubb add <id>` installs an extension at the version the registry pins, after it checks that the extension supports your Kubb version. It also adds a plugin to `kubb.config.ts`.
  - `kubb update` moves installed extensions to the registry version, and `kubb update --check` only lists the updates. `kubb list` shows each installed extension and whether an update exists.
  - A package joins the registry with a `kubb-extension.json` manifest. Each entry pins one npm version or one GitHub release, and Studio runs installed third-party plugins that ship a manifest.
  - `defineExtension` defines a plugin, an adapter, or a parser. `definePlugin`, `defineParser`, and `createAdapter` still work but are deprecated.
  - `KUBB_REGISTRY` points the CLI at another registry.
  
  ```shell
  kubb add plugin-zod
  kubb update --check
  kubb list
  ```

#### Bug Fixes

- Keep `kubb mcp` stdout free of the CLI header, so MCP clients receive only JSON-RPC messages. The header line and the blank line after it broke the MCP stdio rule that stdout carries only protocol messages. ([#4270](https://github.com/kubb-labs/kubb/pull/4270), [`193b67a`](https://github.com/kubb-labs/kubb/commit/193b67abeabe348c6ab977d424ae53a822788144))

### unplugin-kubb

#### Bug Fixes

- Make every bundler integration generate once per build, and fail the build when generation cannot run.
  
  - Generate once per plugin instance. webpack and Rspack no longer rebuild forever in watch mode with `output.clean`, and Astro no longer generates twice.
  - Register the Nuxt module with the Rspack builder too, and generate only in the client build of `nuxt build`. The module now needs `@nuxt/kit` 3.14 or later.
  - Fail the build when `config` is missing. webpack, Rspack, esbuild, and Farm used to log and continue, and Vite and Rolldown threw a `TypeError`.
  - Log `✗ Generation failed` and an error count when generation fails, matching the CLI, instead of `✓ Generation completed`. ([#4266](https://github.com/kubb-labs/kubb/pull/4266), [`3f0d5ed`](https://github.com/kubb-labs/kubb/commit/3f0d5ed496c5236b8d321eb5cc7398d81e7da902))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.8.4 — Oct 13, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Require Kubb 5.8.3 or later in `kubb-extension.json`. ([#4262](https://github.com/kubb-labs/kubb/pull/4262), [`92f9e12`](https://github.com/kubb-labs/kubb/commit/92f9e12ef22bd541df9450e115108551ba467935))

### @kubb/core

#### Bug Fixes

- Registry entries can pin a GitHub release. `RegistryArtifact` adds `{ kind: 'github', package, version, owner, repo, tag, commit }`, and `isRegistryEntry` accepts it. `kubb add` and `kubb update` install it as `github:<owner>/<repo>#<commit>`. ([#4264](https://github.com/kubb-labs/kubb/pull/4264), [`68381fd`](https://github.com/kubb-labs/kubb/commit/68381fd34c6d1667024a8a06e7bdf8b392045f88))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.8.3 — Oct 13, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Ship the overview, options page, and how-to guides in a `docs/` folder instead of `OVERVIEW.md`. ([#4260](https://github.com/kubb-labs/kubb/pull/4260), [`fcd208d`](https://github.com/kubb-labs/kubb/commit/fcd208d9f96d1a5d3feb24c9d0a1bbcbc54f7055))

### @kubb/core

#### Bug Fixes

- Add `maintainers` and `dependencies` to `kubb-extension.json`. Add optional `options` and `guides` fields to `RegistryDetail`, and export the new `RegistryGuide` type. ([#4260](https://github.com/kubb-labs/kubb/pull/4260), [`fcd208d`](https://github.com/kubb-labs/kubb/commit/fcd208d9f96d1a5d3feb24c9d0a1bbcbc54f7055))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.8.2 — Oct 13, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Define `adapterOas`, the parsers, and `pluginBarrel` with `defineExtension`. ([#4258](https://github.com/kubb-labs/kubb/pull/4258), [`ae50bb8`](https://github.com/kubb-labs/kubb/commit/ae50bb86a1f6e6f5042b757ad88b419de90d5672))

### @kubb/core

#### Bug Fixes

- Add `defineExtension` to define a plugin, an adapter, or a parser, and deprecate `definePlugin`, `defineParser`, and `createAdapter` in favor of it. ([#4258](https://github.com/kubb-labs/kubb/pull/4258), [`ae50bb8`](https://github.com/kubb-labs/kubb/commit/ae50bb86a1f6e6f5042b757ad88b419de90d5672))
  
  - Set `kind` to `'plugin'`, `'adapter'`, or `'parser'`. The rest of the object is the same as before, except that a parser takes `build`. `defineParser` still accepts the deprecated `setup` alias, but `defineExtension` does not.
  - Export `defineExtension` from `@kubb/core` and `@kubb/kit`.
  - Keep `definePlugin`, `defineParser`, and `createAdapter` working, now marked `@deprecated`.
  
  ```ts
  // Before
  export const pluginZod = definePlugin<PluginZod>({
    meta: { name: 'plugin-zod' },
    setup(options, kubb) {
      kubb.addGenerator(zodGenerator)
      return options
    },
  })
  
  // After
  export const pluginZod = defineExtension<PluginZod>({
    kind: 'plugin',
    meta: { name: 'plugin-zod' },
    setup(options, kubb) {
      kubb.addGenerator(zodGenerator)
      return options
    },
  })
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.8.1 — Oct 13, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Ship a `kubb-extension.json` manifest and an `OVERVIEW.md` with each package. ([#4253](https://github.com/kubb-labs/kubb/pull/4253), [`b5f137e`](https://github.com/kubb-labs/kubb/commit/b5f137e206d102a29cc3f508d69d50c2305a26e3))

### @kubb/cli

#### Bug Fixes

- Add `kubb add`, `kubb update`, and `kubb list` to install and update extensions from the Kubb registry. ([#4253](https://github.com/kubb-labs/kubb/pull/4253), [`b5f137e`](https://github.com/kubb-labs/kubb/commit/b5f137e206d102a29cc3f508d69d50c2305a26e3))

### @kubb/core

#### Bug Fixes

- `createAdapter` takes an object with `meta`, `setup`, and `build`, like `definePlugin`. Kubb checks the adapter's `meta.compatibility` too.
  
  ```ts
  export const adapterGraphql = createAdapter<AdapterGraphql>({
    meta: { name: 'graphql', compatibility: { kubb: '>=5.8.0' } },
    setup: (options) => ({ ...options, scalars: options.scalars ?? {} }),
    build: (options) => ({ document: null, parse, validate }),
  })
  ```
  
  `defineParser` takes `build` in place of `setup`, and the parser exposes its `options`. The factory form of `createAdapter` and the parser `setup` key are deprecated. ([#4249](https://github.com/kubb-labs/kubb/pull/4249), [`3139832`](https://github.com/kubb-labs/kubb/commit/31398322aacb1cb599662ae54b99cef0ddbdd6e6))
- Add the `kubb-extension.json` manifest types and checks, exported from `@kubb/core` and `@kubb/kit`, and let Studio run installed third-party plugins that ship one. ([#4253](https://github.com/kubb-labs/kubb/pull/4253), [`b5f137e`](https://github.com/kubb-labs/kubb/commit/b5f137e206d102a29cc3f508d69d50c2305a26e3))
- Remove the options `schema` from `definePlugin`, with `PluginOptions`, `StandardSchemaV1`, `plugin.parsedOptions`, the `KUBB_INVALID_OPTIONS` diagnostic, and `@kubb/kit/options`. Type plugin options with TypeScript and apply their defaults in `setup`. `@kubb/kit` no longer depends on `zod`. ([#4252](https://github.com/kubb-labs/kubb/pull/4252), [`2a73acb`](https://github.com/kubb-labs/kubb/commit/2a73acba5e59a0dbbec61c1cb6becb23eef379eb))

### @kubb/plugin-barrel

#### Bug Fixes

- A `barrel: false` plugin that writes to the output root (`output.path` of `'.'` or `''`) no longer removes every other plugin's barrel or empties the root barrel. The barrel plugin now excludes only the files that plugin owns, matched by `meta.pluginName`. Files without an owner are still excluded by the `barrel: false` plugin's subdirectory, as before. A plugin without an `output.path` no longer throws a `TypeError`. ([#4254](https://github.com/kubb-labs/kubb/pull/4254), [`1bfc37a`](https://github.com/kubb-labs/kubb/commit/1bfc37ae6ad637187a4597117ec152c2f73c38da))
- Keep the per-plugin barrels of other plugins when a plugin has no `output.path`. A plugin whose output resolves to the output root, such as a third-party plugin without an `output` option, no longer gets a barrel of its own or claims the other plugins' directories. The root barrel still re-exports its files. ([#4255](https://github.com/kubb-labs/kubb/pull/4255), [`eea0d0d`](https://github.com/kubb-labs/kubb/commit/eea0d0d63a1b6e42b8cc7238e41b75b0393f425d))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.8.0 — Oct 12, 2026

### @kubb/core

#### Bug Fixes

- Add `schema` to `definePlugin` to validate plugin options with any Standard Schema. ([#4244](https://github.com/kubb-labs/kubb/pull/4244), [`6145209`](https://github.com/kubb-labs/kubb/commit/614520944348d43aeb8c13d8dcdd2683b6631135))
- Fix `KUBB_NO_CONTEXT` for plugins that a CommonJS config loads. The ESM and CommonJS builds of `@kubb/core` now share one plugin context, so composables such as `setResolver()` work in both. ([#4246](https://github.com/kubb-labs/kubb/pull/4246), [`dcf2485`](https://github.com/kubb-labs/kubb/commit/dcf24857f35aa665c0dc1e07c7ebe703795c7a02))

### @kubb/kit

#### Features

- Add `@kubb/kit/options` with shared Zod schemas for common plugin options. ([#4245](https://github.com/kubb-labs/kubb/pull/4245), [`d2e57fb`](https://github.com/kubb-labs/kubb/commit/d2e57fbb74340e963c5ebf425d735558487ae173))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.7.0 — Oct 12, 2026

### @kubb/core

#### Features

- `definePlugin` and `defineParser` accept an object with `meta`. Plugins also take `dependencies` and `setup(options, kubb)`. The factory form and `name` are deprecated, and `name` is optional when `meta.name` is set.
  
  Before:
  
  ```ts
  export const pluginZod = definePlugin<PluginZod>((options) => ({
    name: 'plugin-zod',
    dependencies: ['plugin-ts'],
    hooks: {
      'kubb:plugin:setup'(ctx) {
        ctx.addGenerator(zodGenerator)
        ctx.setOptions({ ...options, inferred: options.inferred ?? false })
      },
    },
  }))
  ```
  
  After:
  
  ```ts
  export const pluginZod = definePlugin<PluginZod>({
    meta: { name: 'plugin-zod', version: '5.7.0', compatibility: { kubb: '>=5.7.0' } },
    dependencies: { 'plugin-ts': { version: '>=5.0.0' } },
    setup(options, kubb) {
      kubb.addGenerator(zodGenerator)
      return { ...options, inferred: options.inferred ?? false }
    },
  })
  ```
  
  A mismatch in `meta.compatibility` or `dependencies` fails the run with `KUBB_INCOMPATIBLE_EXTENSION`, `KUBB_MISSING_DEPENDENCY`, or `KUBB_INCOMPATIBLE_DEPENDENCY`. ([#4241](https://github.com/kubb-labs/kubb/pull/4241), [`dfe8df8`](https://github.com/kubb-labs/kubb/commit/dfe8df8364f5fdbe80587036d955c36407ee4edd))
- Add composables to `kubb/kit`, so plugins can call `addGenerator()` and the other setup helpers inside `kubb:plugin:setup` without passing `ctx` around. ([#4240](https://github.com/kubb-labs/kubb/pull/4240), [`f7ee401`](https://github.com/kubb-labs/kubb/commit/f7ee4014038910fc2932629e33f6d9c60801edcd))
  
  - `addGenerator()`, `setResolver()`, `addMacro()`, `setMacros()`, `setOptions()`, `injectFile()`, and `requirePlugin()` each call the `ctx` method with that name. `requirePlugin(name)` is typed through `Kubb.PluginRegistry`.
  - `useOptions()` and `useConfig()` return `ctx.options` and `ctx.config`.
  - `useKubb()` returns the setup context. `tryUseKubb()` returns `undefined` outside setup.
  
  The context survives an `await` in setup and is scoped to one plugin at a time. Calling a composable outside setup fails with the new `KUBB_NO_CONTEXT` diagnostic.
  
  ```ts
  import { addGenerator, definePlugin, setResolver } from 'kubb/kit'
  
  export const pluginExample = definePlugin(() => ({
    name: 'plugin-example',
    hooks: {
      async 'kubb:plugin:setup'() {
        await loadTemplates()
        setResolver(resolverExample)
        addGenerator(exampleGenerator)
      },
    },
  }))
  ```

### @kubb/plugin-barrel

#### Bug Fixes

- Define `pluginBarrel` with the object form of `definePlugin`. ([#4241](https://github.com/kubb-labs/kubb/pull/4241), [`dfe8df8`](https://github.com/kubb-labs/kubb/commit/dfe8df8364f5fdbe80587036d955c36407ee4edd))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.6.3 — Oct 12, 2026

### @kubb/core

#### Bug Fixes

- Add generic checks for plugin setup, so plugins no longer need their own helpers.
  
  - `ctx.requirePlugin(name)` in `kubb:plugin:setup` returns the plugin, or fails the run with `KUBB_PLUGIN_NOT_FOUND`. The error names the plugin that needs it.
  - `assertPluginOption({ plugin, option, value, allowed })` fails with `KUBB_INVALID_PLUGIN_OPTIONS` and lists the allowed values when an option holds anything else.
  - `createMockedSetupContext()` in `@kubb/kit/testing` builds the setup context for unit tests. Its `requirePlugin` fails like the real one.
  
  A plugin listed in `dependencies` but missing from the config no longer logs a `KUBB_PLUGIN_NOT_FOUND` warning. `dependencies` still declares the plugins a plugin builds on; call `ctx.requirePlugin` as well when the plugin cannot work without one. ([#4238](https://github.com/kubb-labs/kubb/pull/4238), [`4cc8047`](https://github.com/kubb-labs/kubb/commit/4cc804767d48713c1aa3c09c8820827acbce1f81))

### @kubb/mcp

#### Bug Fixes

- Validate MCP tool arguments with Zod Mini instead of valibot, so Kubb uses one validation library. Tool input schemas stay the same. Invalid arguments now return Zod's error messages, such as `Too small: expected string to have >=1 characters`. ([#4234](https://github.com/kubb-labs/kubb/pull/4234), [`80825c4`](https://github.com/kubb-labs/kubb/commit/80825c4c0f14efaf71d55fc706a5b8ca2a83215e))

### @kubb/studio

#### Bug Fixes

- Harden the `kubb studio` agent with safer config edits, sandbox spec checks, and live reloads of JavaScript configs.
  
  - Send Studio a JSON copy of plugin options, so config functions are never callable from Studio, and accept only inline spec content in a sandbox agent.
  - Validate each config edit on its own, refuse `__proto__`, `constructor`, and `prototype` keys, and rewrite only the text an edit targets, including in `module.exports` configs.
  - Reload `kubb.config.js`, `.mjs`, and `.cjs` on every generation instead of keeping the first version.
  - Warn with `KUBB_PLUGIN_NOT_FOUND` for a missing plugin dependency, count a throwing `kubb:plugin:setup` as a failed plugin, and keep the previous output when a run with `output.clean` fails early.
  - Hash in-memory output the way it is written, and clarify the `kubb studio` log lines for in-memory runs, canceled runs, and a takeover. ([#4233](https://github.com/kubb-labs/kubb/pull/4233), [`e1e74ee`](https://github.com/kubb-labs/kubb/commit/e1e74ee3f78ff5430dcfc05bfe4062e35228b9b1))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.6.2 — Oct 11, 2026

### @kubb/studio

#### Bug Fixes

- Fix `kubb studio snapshot` failing with `Cannot read properties of undefined (reading 'readItem')` when `kubb.config.ts` does not set `storage`. The snapshot now reads the generated files from the default fs storage. ([#4231](https://github.com/kubb-labs/kubb/pull/4231), [`6876c64`](https://github.com/kubb-labs/kubb/commit/6876c6476318bc983af0f2b094ceac7371541624))
- Remove the `kubb-snapshot-*` temp folder when two generated files sanitize to the same path, instead of leaving it behind. ([#4229](https://github.com/kubb-labs/kubb/pull/4229), [`905f027`](https://github.com/kubb-labs/kubb/commit/905f027ca7a4b90fdca84a9c78cedd2f0c98f19a))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.6.1 — Oct 11, 2026

### @kubb/cli

#### Bug Fixes

- Rebuild once per editor save in `kubb generate --watch`. An atomic save (write a temp file, then rename it) could trigger two rebuilds, because the 100 ms debounce matched chokidar's 100 ms atomic-save window. The debounce is now 250 ms. ([#4227](https://github.com/kubb-labs/kubb/pull/4227), [`4ba64cf`](https://github.com/kubb-labs/kubb/commit/4ba64cf431201531556e41efd7b7ca2ea386d1a9))

### @kubb/core

#### Bug Fixes

- Add `kubbStorage`, an unstorage fs storage for the files Kubb keeps for itself under `~/.kubb`, with a temp folder as fallback. ([#4225](https://github.com/kubb-labs/kubb/pull/4225), [`30f9f4d`](https://github.com/kubb-labs/kubb/commit/30f9f4d1bd4bf190564d54b953e8b6e27a558c3a))
  
  - Use `kubbStorage({ base })` or `resolveKubbDir(base)` to resolve `base` inside `KUBB_HOME` (default `~/.kubb`). An absolute `base` is used as is, and a folder that is not writable falls back to the OS temp directory.
  - Keep the files private: the folder gets mode 0700.
  - Write `file` and `html` reports to `.kubb` through it.
  - Name log files after the config with every character other than letters, digits, `_`, and `-` replaced by `-`, as the `html` reporter already did.
  - Keep existing pairings: `kubb studio` reads its credential and machine secret from the same files under `~/.kubb/projects`.
  
  ```typescript
  import { kubbStorage } from '@kubb/core'
  
  const storage = kubbStorage({ base: 'cache' })
  await storage.setItem('last-run.json', { at: Date.now() })
  ```

### @kubb/studio

#### Bug Fixes

- Connect to Kubb Studio over one WebSocket, and publish CI snapshots in one request. Needs a Kubb Studio release that accepts Kubb 5.6.1 agents. ([#4225](https://github.com/kubb-labs/kubb/pull/4225), [`30f9f4d`](https://github.com/kubb-labs/kubb/commit/30f9f4d1bd4bf190564d54b953e8b6e27a558c3a))
  
  - Replace `runConnection` and `createClient` with `connectAgent`. It resolves on shutdown and rejects with `InvalidAgentTokenError` when Studio refuses the token, so the host pairs again in its own loop. Pass one `hooks` emitter instead of `installLogger`.
  - Replace `createAgent`, `createJob`, and `waitForJob` with `createSnapshot`. It generates like `kubb generate`, with the formatter, the linter, and `output.postGenerate`. It then packs the tarball and sends one `POST /api/snapshots` with the CI API key. Snapshots come only from CI now, so the `publishSnapshot` RPC is gone.
  - Pass a `machineId` to `pairAgent`. `setStorage`, `createFileStorage`, `machineTokenFrom`, `connectWebSocketRpc`, `startPairing`, and `pollForPairingToken` are removed, and the runtime no longer reads `KUBB_AGENT_SECRET`.
  - Rename the `studio:*` hooks to `studio:connected`, `studio:disconnected`, `studio:reconnecting`, `studio:command`, `studio:warn`, and `studio:error`.
  - Drop `--timeout` and the `--allow-*` flags from `kubb studio snapshot`. Overlapping CI runs no longer end each other's session, so they need no `concurrency` group.
  
  ```typescript
  // Before
  await runConnection({ credentials: { token }, clientOptions: () => ({ configPath, loadConfig, version, installLogger }), onTokenRejected: async () => null })
  
  // After
  await connectAgent({ token, configPath, loadConfig, version, hooks, signal })
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.6.0 — Oct 10, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Internal cleanup of `@kubb/adapter-oas` with no change to generated output. ([#4216](https://github.com/kubb-labs/kubb/pull/4216), [`8708135`](https://github.com/kubb-labs/kubb/commit/8708135eb00a2b7d17c29a17b4c2cc89ea6c4da7))

### @kubb/ast

#### Bug Fixes

- Type a `format: 'date-time'` schema as a plain string node in `InferSchemaNode` when `dateType` is `false`, matching what the adapter produces. ([#4217](https://github.com/kubb-labs/kubb/pull/4217), [`396dde2`](https://github.com/kubb-labs/kubb/commit/396dde2496ef1504fdceb32b88f9135140a27d6d))
- Internal cleanup of `@kubb/ast` with no change in behavior. ([#4204](https://github.com/kubb-labs/kubb/pull/4204), [`b87f7e4`](https://github.com/kubb-labs/kubb/commit/b87f7e42e43ddb296ce4fb504ddcf422696f57c2))
- Visit schemas inside a tuple's `rest` and inside `patternProperties`, so refs there are collected, transformed by macros, and imported in generated files.
  
  - `transform`, `collect` and `collectImportedRefNames` now reach `rest` and `patternProperties` on a `SchemaNode`.
  - `createInput()` gives every node its own `schemas`, `operations` and `meta` objects instead of sharing one default. ([#4188](https://github.com/kubb-labs/kubb/pull/4188), [`62485c5`](https://github.com/kubb-labs/kubb/commit/62485c55cd6b6ce5e66f97449d5baeb15f99cc48))

### @kubb/cli

#### Bug Fixes

- Run `output.format`, `output.lint` and `output.postGenerate` through `@kubb/core` instead of the CLI's own copies, so every host runs the same passes. ([#4215](https://github.com/kubb-labs/kubb/pull/4215), [`ecf2b25`](https://github.com/kubb-labs/kubb/commit/ecf2b25c9b254cdc2b46decd725fdb7c4467dbe7))
- Reorganize the CLI internals: config discovery moves to its own module, the logger helpers fold into the loggers that use them, and every command loads its runner the same way. Every command, flag and printed line stays the same. ([#4211](https://github.com/kubb-labs/kubb/pull/4211), [`a2c9cd7`](https://github.com/kubb-labs/kubb/commit/a2c9cd7267620c60b5855d16e6e4374a18611522))
- `kubb studio` accepts a flag value after a space, such as `kubb studio --open --url http://localhost:3000` or `--config ./kubb.config.ts`, instead of failing with "Command not found". ([#4221](https://github.com/kubb-labs/kubb/pull/4221), [`8dc93fc`](https://github.com/kubb-labs/kubb/commit/8dc93fc76e63f8c49172cdc04568cb00695c5d33))
- Keep stdout clean for the MCP stdio transport: the telemetry notice and the `kubb mcp` startup banner print on stderr, so the JSON-RPC stream no longer starts with a stray line. `@kubb/mcp` also declares `jiti` as a dependency instead of bundling its own copy. ([#4189](https://github.com/kubb-labs/kubb/pull/4189), [`10c1f3b`](https://github.com/kubb-labs/kubb/commit/10c1f3b6de887e2cc9deedd8d2d25c596dddef92))

### @kubb/core

#### Features

- Run `output.format`, `output.lint` and `output.postGenerate` from `Kubb.generate()` by default, so every host gets the same passes.
  
  - Adds `runOutputPasses` and `runHook`, the one implementation of the format, lint and post-generate steps. `runHook` spawns the command with `node:child_process`, in the config `root`, and emits `kubb:hook:start`, `kubb:hook:line` and `kubb:hook:end` itself.
  - `generate({ processOutput })` still replaces the passes when a host needs to; its context now also carries `hooks` and `signal`.
  - `unplugin-kubb` and `kubb mcp` start honoring `output.format`, `output.lint` and `output.postGenerate`, which they ignored before. ([#4196](https://github.com/kubb-labs/kubb/pull/4196), [`50617dd`](https://github.com/kubb-labs/kubb/commit/50617ddbe0c5a1b0ae78ffab3b8efb0a90bd5295))

#### Bug Fixes

- Import types from the modules that define them instead of internal re-export barrels. The public exports are unchanged. ([#4222](https://github.com/kubb-labs/kubb/pull/4222), [`2667074`](https://github.com/kubb-labs/kubb/commit/2667074a89d1753e5fb8a63643de6eb0cc1874b0))
- Run `output.format`, `output.lint` and `output.postGenerate` commands through `tinyexec`, which resolves Windows command shims and the project's `node_modules/.bin`.
  
  Formatter and linter detection for `'auto'` also finds a tool installed only in `node_modules/.bin` under `config.root`, the folder the tool then runs from. The browser opener and the `kubb studio start` background worker spawn through `tinyexec` too. ([#4218](https://github.com/kubb-labs/kubb/pull/4218), [`0fb79d5`](https://github.com/kubb-labs/kubb/commit/0fb79d56b52c32d621875857135877b26b001ab0))
- Fold single-use helpers and duplicated types in the core driver, resolver, storage and diagnostics. Generated output and the plugin API do not change. ([#4203](https://github.com/kubb-labs/kubb/pull/4203), [`d1b5a6a`](https://github.com/kubb-labs/kubb/commit/d1b5a6a717fde727c0a9c0bfb3ab72aa8e60e844))
- Keep a failing hook listener's error message to the hook name. The message no longer serializes the hook arguments, which could be a whole config or AST subtree. ([#4193](https://github.com/kubb-labs/kubb/pull/4193), [`ee09318`](https://github.com/kubb-labs/kubb/commit/ee09318741f86c00512f3c862e9d0e05aadd6f95))
- Correct three doc comments so they match what the code does: `group.name` keeps the first path segment as written for `path` groups, the `defaultBanner` example shows the banner Kubb writes, and the Studio heartbeat note says a ping is persisted at most once an hour. ([#4186](https://github.com/kubb-labs/kubb/pull/4186), [`425998f`](https://github.com/kubb-labs/kubb/commit/425998fb04946afc1493f22ee859eadb1f3b8d8c))

### @kubb/kit

#### Bug Fixes

- `@kubb/kit` now exports the `Diagnostic` type. `@kubb/ast` exports `collectSchemaRefs`, the set of schema names a node references. `@kubb/adapter-oas` depends on `@kubb/kit` only, with no change to generated output. ([#4210](https://github.com/kubb-labs/kubb/pull/4210), [`76d1ec8`](https://github.com/kubb-labs/kubb/commit/76d1ec8048ba3d8decaf07d354d7132d7cbc8790))

### @kubb/mcp

#### Bug Fixes

- The `validate` tool no longer prints the unreachable 'install @kubb/adapter-oas' hint. ([#4197](https://github.com/kubb-labs/kubb/pull/4197), [`465e220`](https://github.com/kubb-labs/kubb/commit/465e2205fd1d90b1f3bb40f11a2030f0cb0f0042))

### @kubb/parser-ts

#### Bug Fixes

- Load TypeScript only on the first `print` or `copy` call, so a run that only parses files starts faster. ([#4205](https://github.com/kubb-labs/kubb/pull/4205), [`12428cc`](https://github.com/kubb-labs/kubb/commit/12428cc4898029beda20d35fb8f34fcf402d66e4))
- Resolve a relative import path from the importing file's directory instead of dropping the first `../`, which produced a wrong path when the target sat outside that directory. ([#4190](https://github.com/kubb-labs/kubb/pull/4190), [`2dbb0cd`](https://github.com/kubb-labs/kubb/commit/2dbb0cdc3611ef0449979f9195dfe792900d068d))

### @kubb/plugin-barrel

#### Bug Fixes

- The `@kubb/core` peer dependency warning is gone. A plugin `output.path` that resolves outside `config.output.path` is now reported as a `KUBB_PATH_TRAVERSAL` diagnostic. Generated barrels are unchanged. ([#4202](https://github.com/kubb-labs/kubb/pull/4202), [`e872176`](https://github.com/kubb-labs/kubb/commit/e87217657f9bd7c2ac96ff4cf65354a1307ab8f0))

### @kubb/renderer-jsx

#### Bug Fixes

- Type JSX children as an array instead of any iterable, which the renderer never walked, so a `Set` or generator passed as children is now a type error instead of silently rendering nothing. The element type also carries its `$typeof` brand, and the renderer only walks elements the Kubb JSX runtime created. ([#4192](https://github.com/kubb-labs/kubb/pull/4192), [`068f4a9`](https://github.com/kubb-labs/kubb/commit/068f4a9ec2f193b4f29f8492d741819bb75155b0))
- Internal rewrite of the JSX renderer with no change to the rendered `FileNode` output. ([#4202](https://github.com/kubb-labs/kubb/pull/4202), [`e872176`](https://github.com/kubb-labs/kubb/commit/e87217657f9bd7c2ac96ff4cf65354a1307ab8f0))

### @kubb/studio

#### Features

- Studio runs a generation through `@kubb/core`, so the format, lint and `output.postGenerate` passes run inside core. A failing pass fails the job and arrives as a `kubb:diagnostic` event with the code `KUBB_FORMAT_FAILED`, `KUBB_LINT_FAILED` or `KUBB_POST_GENERATE_FAILED`. The output manifest is committed after the passes, so the next run skips files the formatter already handled. ([#4214](https://github.com/kubb-labs/kubb/pull/4214), [`56a24f2`](https://github.com/kubb-labs/kubb/commit/56a24f23d7acf8bb13ee279d9f7f0f59e812b1da))

#### Bug Fixes

- Internal cleanup of `@kubb/studio`. A config edit whose value is a class instance, such as a `Date`, is now refused as not a literal, matching the protocol's `OptionValue` type. ([#4208](https://github.com/kubb-labs/kubb/pull/4208), [`9971e64`](https://github.com/kubb-labs/kubb/commit/9971e64685124daea7dc06a383a3f4519deae34f))
- Accept `[::1]` as a loopback host for plaintext snapshot uploads, matching the WebSocket check, so a local Studio reachable over IPv6 works the same as over IPv4. ([#4191](https://github.com/kubb-labs/kubb/pull/4191), [`86e5ed7`](https://github.com/kubb-labs/kubb/commit/86e5ed787f9c6a792b6f1ac74225812c4d9f75af))
- Use the global `WebSocket` (Node 22 and later) instead of the `ws` package for the agent connection.
  
  - A failed handshake still settles as close code 1006. ([#4212](https://github.com/kubb-labs/kubb/pull/4212), [`caf454f`](https://github.com/kubb-labs/kubb/commit/caf454ff04a46aaa7e8b3819889b3cf830cf56fd))

### unplugin-kubb

#### Bug Fixes

- `unplugin-kubb` declares `@kubb/core` as a dependency only, so the peer dependency warning is gone. `@kubb/parser-md` has no behavior change. ([#4201](https://github.com/kubb-labs/kubb/pull/4201), [`719f6bd`](https://github.com/kubb-labs/kubb/commit/719f6bdbb927ce82c7bf4bb791d659de4ee2cecd))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.5.6 — Oct 8, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Preserve metadata (`deprecated`, `nullable`, `readOnly`, `writeOnly`, `default`, `examples`) on schemas without explicit `type` when falling back to `emptySchemaType`. ([#4179](https://github.com/kubb-labs/kubb/pull/4179), [`66a20f1`](https://github.com/kubb-labs/kubb/commit/66a20f101ad1efaac2e53ab07ca47b4e67158526))
- Resolve required-only `oneOf` and `anyOf` union branches against sibling schemas and properties. ([#4180](https://github.com/kubb-labs/kubb/pull/4180), [`7e2c4c2`](https://github.com/kubb-labs/kubb/commit/7e2c4c2d38958d6fcddc5ce9c997adf9b6241b97))

### @kubb/cli

#### Bug Fixes

- Report `kubb` as the telemetry service name instead of `kubb-core`. ([#4177](https://github.com/kubb-labs/kubb/pull/4177), [`04e7b50`](https://github.com/kubb-labs/kubb/commit/04e7b501cf27bf1fb56b53e8f5e72bf77ebee250))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle), [@xeoneux](https://github.com/xeoneux)

## v5.5.5 — Oct 7, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Fix a batch of small bugs:
  
  - `@kubb/adapter-oas`: resolve local `$ref` pointers per RFC 6901, so `#/paths/~1pets/get` and keys with `~` or an encoded `/` resolve. On Windows, an absolute input such as `C:\specs\api.yaml` no longer counts as a URL, so a missing file now reports `KUBB_INPUT_NOT_FOUND` instead of failing later.
  - `@kubb/mcp`: reload `kubb.config.ts` on every tool call. The server cached the first load, so edits only showed up after a restart.
  - `@kubb/cli`: `CI=false` and `CI=0` no longer count as running in CI, and `kubb init` detects Bun from `bun.lock` as well as `bun.lockb`.
  - `@kubb/studio`: a failing format, lint or `postGenerate` command reports one `kubb:error` instead of two.
  - `@kubb/renderer-jsx`: fix the `meta` prop type on `<kubb-file>`, which referenced `FileNode` without importing it. ([#4175](https://github.com/kubb-labs/kubb/pull/4175), [`11cd291`](https://github.com/kubb-labs/kubb/commit/11cd291dec1fc7f72e922db82d0d1bb16df4fd61))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.5.4 — Oct 7, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Report spec validation problems as `KUBB_INVALID_SPEC` warnings during `kubb generate`. The adapter validated the spec by default but discarded the result, so an invalid spec generated silently. Each problem is now listed and generation continues. Set `validate: false` on the adapter to skip the check, which on a large spec saves about 20% of the run. ([#4172](https://github.com/kubb-labs/kubb/pull/4172), [`75b2c47`](https://github.com/kubb-labs/kubb/commit/75b2c475a2928c5f6571cd9e1c5ab23efbf80010))

### @kubb/cli

#### Bug Fixes

- Print output and errors for a `kubb.config.ts` that does not use `defineConfig`. Such a config has no `reporters`, so `kubb generate` attached no logger and exited with code 1 without saying why. It now falls back to the built-in reporters. ([#4170](https://github.com/kubb-labs/kubb/pull/4170), [`dd2a728`](https://github.com/kubb-labs/kubb/commit/dd2a72899e1fe18110fe01b930f2f858eb324c07))
- Print one `✗` before an error instead of two. The error handler added its own `✗`, and the spinner it stopped added another, so a failing plugin setup printed `✗ ✗ No client plugin is registered.` ([#4173](https://github.com/kubb-labs/kubb/pull/4173), [`464523a`](https://github.com/kubb-labs/kubb/commit/464523a88194b2734589aaecc423028438e052b6))

### @kubb/parser-ts

#### Bug Fixes

- Load `typescript` with `require` instead of `import`. When ESM code imports a CommonJS package, Node keeps a second copy of its source, and for TypeScript that copy is about 9 MB. With `plugin-ts` and `plugin-zod` loaded, heap drops by about 9 MB and RSS by about 25 MB, which matters most for the long-running `kubb studio` agent. ([#4169](https://github.com/kubb-labs/kubb/pull/4169), [`34b95e8`](https://github.com/kubb-labs/kubb/commit/34b95e89840b327ad24f9448043a02da0b3b8950))

### @kubb/studio

#### Bug Fixes

- Lower the memory the `kubb studio` agent uses while idle. `tsdown` and `magicast` now load only when Studio packs a snapshot or reads or edits `kubb.config.ts`. The agent also drops its reference to a finished generation's output, which held every generated file in memory when `allowWrite` was off. ([#4169](https://github.com/kubb-labs/kubb/pull/4169), [`c705ba7`](https://github.com/kubb-labs/kubb/commit/c705ba7931f7562ceff80a6cf5d2509afba386f1))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.5.3 — Oct 6, 2026

### @kubb/cli

#### Bug Fixes

- Restore the telemetry source header so CLI usage events reach the existing ingestion source. ([`acff588`](https://github.com/kubb-labs/kubb/commit/acff58884dedafcfd41e25ef6294005b2f12b192))
- Make plugin usage easier to filter in telemetry. Send plugin names in `kubb.plugins` and boolean usage flags in `kubb.plugin.<name>`. Preserve detailed options under `kubb.plugin_options`. ([#4167](https://github.com/kubb-labs/kubb/pull/4167), [`4766cf9`](https://github.com/kubb-labs/kubb/commit/4766cf9802306b01202c48cc92896baa820c4b04))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.5.2 — Oct 5, 2026

### @kubb/studio

#### Bug Fixes

- Keep plugin and adapter options from `kubb.config.ts` that can't be sent as JSON, such as `macros`, resolver functions, and `RegExp` patterns, when merging Studio's options for a generate. Before, Studio's lossy copy replaced them, so custom macros stopped running. ([#4162](https://github.com/kubb-labs/kubb/pull/4162), [`d798e0a`](https://github.com/kubb-labs/kubb/commit/d798e0a39712fb104254322cf55c61c7293797ff))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.5.1 — Oct 5, 2026

### @kubb/core

#### Bug Fixes

- Point diagnostic documentation links to the matching sections in the consolidated diagnostic reference. ([#4156](https://github.com/kubb-labs/kubb/pull/4156), [`d3711ad`](https://github.com/kubb-labs/kubb/commit/d3711adc4ac817897a22c6d13f8c5fbc2ff8e7fa))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.5.0 — Oct 5, 2026

### @kubb/adapter-oas

#### Features

- Automatically recognize OpenAPI 3.1 `oneOf`/`anyOf` const unions as named enums when their members have distinct, non-empty titles and distinct string or number values. Member titles and descriptions are retained alongside their original wire values, without an additional adapter option. Recognition runs after Kubb's existing upgrade to OpenAPI 3.1. Ordinary enum unions and incomplete, ambiguous or additionally constrained unions retain their existing representation. Recognition can change generated enum exports, such as a literal-union `Status` type becoming an enum-backed `StatusKey` with `@kubb/plugin-ts` and `enum.type: 'asConst'`. ([#4155](https://github.com/kubb-labs/kubb/pull/4155), [`0d3468f`](https://github.com/kubb-labs/kubb/commit/0d3468fcaa2218cdfecdd3a6813386f5691b0df1))

### Contributors

Thanks to everyone who contributed to this release:

[@pkasarda](https://github.com/pkasarda)

## v5.4.5 — Oct 3, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Numbers with a `format` such as `double`, `float` or `int32` keep their `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum` and `multipleOf` constraints, so `{ type: 'number', format: 'double', minimum: -90, maximum: 90 }` generates `z.number().min(-90).max(90)` again. `int64` and `uint64` now keep `multipleOf` as well. ([#4149](https://github.com/kubb-labs/kubb/pull/4149), [`8ff2b1e`](https://github.com/kubb-labs/kubb/commit/8ff2b1e74cf741965447ad58a33c5d3a1ba12a23))

### @kubb/parser-ts

#### Bug Fixes

- Keep package import and export specifiers unchanged when applying the `extension` option. ([#4147](https://github.com/kubb-labs/kubb/pull/4147), [`31ad673`](https://github.com/kubb-labs/kubb/commit/31ad673781d6c62410c69ed8c5dbf5c5489ab994))

### Contributors

Thanks to everyone who contributed to this release:

[@mheob](https://github.com/mheob), [@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.4.4 — Oct 3, 2026

### @kubb/cli

#### Bug Fixes

- The background worker started by `kubb studio start` now shows up as `Kubb` in process lists, like the main CLI. ([#4145](https://github.com/kubb-labs/kubb/pull/4145), [`81aa079`](https://github.com/kubb-labs/kubb/commit/81aa07992b3a06a426165219ad2c387088ee7f56))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.4.3 — Oct 2, 2026

### @kubb/studio

#### Bug Fixes

- Add an optional `cursor` and `limit` to `readFiles`, so a caller can page through a large generated file. The reply carries only that page's lines plus `pages[path]` with the `nextCursor` (`null` after the last page) and the file's `totalLines`. Reads without a `limit` behave as before. ([#4140](https://github.com/kubb-labs/kubb/pull/4140), [`3bb9df6`](https://github.com/kubb-labs/kubb/commit/3bb9df67383285d2719f98bc30df59368a7ac3e0))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.4.2 — Oct 1, 2026

### @kubb/cli

#### Bug Fixes

- Log Studio commands, warnings and each generation run in the background worker log, so it no longer stops at `connected`. ([#4135](https://github.com/kubb-labs/kubb/pull/4135), [`9e33c7e`](https://github.com/kubb-labs/kubb/commit/9e33c7e8b52a24cc3a1ca387f89628bd6aa0562f))

### kubb

#### Bug Fixes

- Describe Kubb as a way to turn your API spec into type-safe code in the package description, README and CLI intro. ([#4137](https://github.com/kubb-labs/kubb/pull/4137), [`b25ce0d`](https://github.com/kubb-labs/kubb/commit/b25ce0d0ca4e5024a59b6ca7e3dbe3e1ac5c79bc))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.4.1 — Sep 29, 2026

### @kubb/cli

#### Bug Fixes

- Add `kubb studio start` and `stop` for a background connection per project. `status` reports its connection state and log path, and `logout` stops it before removing credentials. Rejected tokens stop the worker until you log in again.

  Use one shared connection loop for the CLI and Docker agent. Abort pending registration on shutdown and wait for canceled generation cleanup before reconnecting. ([#4128](https://github.com/kubb-labs/kubb/pull/4128), [`5d9151c`](https://github.com/kubb-labs/kubb/commit/5d9151c4c74e6c93e215ac24dfff0f270c64e771))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.4.0 — Sep 29, 2026

### @kubb/core

#### Features

- Add `this.import(...)` to printer handlers and `printer.drainImports()`, so a `printer.nodes` handler can declare the import its output needs. Allow `resolver.imports` to be overridden through `ResolverPatch` without a cast. ([#4130](https://github.com/kubb-labs/kubb/pull/4130), [`0d737e2`](https://github.com/kubb-labs/kubb/commit/0d737e227e8c21a37a2554aa7129434843bef811))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.19 — Sep 26, 2026

### @kubb/studio

#### Bug Fixes

- Fix `kubb studio snapshot` saying "No snapshot of `main` to compare with" even when a CI agent for the base branch already exists and simply has no snapshot of this package yet, such as a package newly added in the pull request. `branchChanges` now carries `baseFound`, and the summary line tells the two cases apart: "No snapshot of `main` to compare with" (no agent has run there) versus "No snapshot of `main` for this package yet" (the agent exists, this package is new to it). ([#4123](https://github.com/kubb-labs/kubb/pull/4123), [`3561e19`](https://github.com/kubb-labs/kubb/commit/3561e1977c36056a0727566175c3b40edf8c097d))
- Remove `allowInput` from `AgentPermissions` and the `--allow-input`/`KUBB_AGENT_ALLOW_INPUT` flag. Only a sandbox agent can generate from an OpenAPI spec sent by Studio; every other agent always reads its spec from disk, so this was never actually a permission a host could opt into. ([#4124](https://github.com/kubb-labs/kubb/pull/4124), [`292350e`](https://github.com/kubb-labs/kubb/commit/292350e28f01c65e277cf32288724fb8bc0ca4d8))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.18 — Sep 25, 2026

### @kubb/studio

#### Bug Fixes

- Organize the Studio runtime into protocol, operations, and runtime layers. ([#4121](https://github.com/kubb-labs/kubb/pull/4121), [`63f951a`](https://github.com/kubb-labs/kubb/commit/63f951a6efbdd27208df4e792cded4ea7e22973a))
- `kubb studio snapshot` runs its snapshot job on the agent process it connected, so two overlapping pipelines of the same CI agent never build each other's checkout.
  
  - `createJob` accepts `instanceId`, and sends it on `POST /api/jobs`. A Studio that does not know the field ignores it.
  - `createClient` accepts an `instanceId`, so a host that queues its own jobs can name its process. Without one, each client still gets a random id. ([#4119](https://github.com/kubb-labs/kubb/pull/4119), [`955b6b5`](https://github.com/kubb-labs/kubb/commit/955b6b557135d18b173aa237bd0876dac388abef))
- Remove `memoryBudgetMb` from `AgentCapacity`, along with the `KUBB_AGENT_MEMORY_BUDGET_MB` environment variable. An agent no longer refuses a job for memory, and its heartbeat always reports `accepting: true`. ([#4117](https://github.com/kubb-labs/kubb/pull/4117), [`d3996ef`](https://github.com/kubb-labs/kubb/commit/d3996ef6ead14995ade6378963ee0e45b9bbd5f5))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.17 — Sep 25, 2026

### @kubb/studio

#### Bug Fixes

- Improve Studio agent connections, job isolation, retries, capacity reporting, and close handling. Add GitHub/GitLab branch snapshots and fail-fast token rejection handling to the CLI. ([#4110](https://github.com/kubb-labs/kubb/pull/4110), [`327bfe9`](https://github.com/kubb-labs/kubb/commit/327bfe9d2a38caacfc0707345a5f532f264b2754))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.16 — Sep 24, 2026

### @kubb/studio

#### Bug Fixes

- Align how `kubb studio`, the Docker agent, and `kubb studio snapshot` pair, connect, and log. The runtime no longer prints or knows its host, pairing takes a `type` through the new `pairAgent`, and snapshots report the files changed since the previous one. ([#4098](https://github.com/kubb-labs/kubb/pull/4098), [`555e057`](https://github.com/kubb-labs/kubb/commit/555e057827aed831b755035ffab2a3e84a120629))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.15 — Sep 24, 2026

### @kubb/core

#### Bug Fixes

- Files emitted with `copy` now follow the parser's `extension` option. Parsers can implement the new `copy(file, source)` hook to turn a copied file into nodes, and `parserTs`/`parserTsx` use it to lift a template's imports and exports into import and export nodes. ([#4096](https://github.com/kubb-labs/kubb/pull/4096), [`050f6f9`](https://github.com/kubb-labs/kubb/commit/050f6f98d4150a2bd9b26d1937a56c1b0a89fd72))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.14 — Sep 24, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Keep a binary response or request body typed as a blob for any non-JSON media type (`application/pdf`, `image/png`, ...), not just `application/octet-stream`. A newer `@scalar/openapi-upgrader` release started emptying `format: 'binary'` schemas for every media type on the OAS 3.1 upgrade, not just `application/octet-stream`, so those bodies fell back to `emptySchemaType` instead of resolving to a blob. ([#4094](https://github.com/kubb-labs/kubb/pull/4094), [`cfcb497`](https://github.com/kubb-labs/kubb/commit/cfcb497977f246d02dac9cc8f88a2a230ab8734e))

### @kubb/ast

#### Bug Fixes

- Add `isBareRef` for detecting unmodified schema references. ([#4093](https://github.com/kubb-labs/kubb/pull/4093), [`c7a9157`](https://github.com/kubb-labs/kubb/commit/c7a91570a9f9ad176fb4580094476406ac5b9997))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.13 — Sep 23, 2026

### @kubb/studio

#### Bug Fixes

- Keep recent generations by job id and snapshot the output directory before each run, so Studio can diff a run against an earlier one or against the files on disk. Agents with a project keep them in `node_modules/.cache/kubb`, so they survive a restart, and sandboxes keep them in memory. `KUBB_AGENT_MAX_GENERATIONS` (default 8), `KUBB_AGENT_MAX_GENERATIONS_MB` (default 100) and `KUBB_AGENT_MAX_SNAPSHOT_MB` (default 50) set the limits. Breaking for the Studio connection: `readFiles` now takes a `jobId` and a `source`, and `GenerateResult.changes` is replaced by `hashes` and `disk.hashes`. `@kubb/core` now exports `cacheStorage`. ([#4090](https://github.com/kubb-labs/kubb/pull/4090), [`7b517b8`](https://github.com/kubb-labs/kubb/commit/7b517b80d2d80a90878e7854528345e3836ebcac))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.12 — Sep 23, 2026

### @kubb/studio

#### Bug Fixes

- Report which files a Studio run added, changed, or removed, and serve the previous run's contents so Studio can show a diff.
  
  - `GenerateResult.changes` maps each path that differs from the session's previous successful run to `added`, `changed`, or `removed`. Unchanged files are left out, and the field is absent on a session's first run.
  - `readFiles` takes `revision: 'previous'` to read the run before the latest one, including files the latest run removed. The previous run is read into memory before the next run starts, so a session that writes to disk can still be diffed after its files are overwritten.
  - A failed run leaves the last successful run as the one to compare against.
  - `FileChange` is exported from `@kubb/studio`. ([#4086](https://github.com/kubb-labs/kubb/pull/4086), [`300186d`](https://github.com/kubb-labs/kubb/commit/300186d94395921012334877c291e8065dd591ef))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.11 — Sep 21, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Generate `Blob` for multipart binary properties after upgrading an OpenAPI 3.0 document to 3.1. ([#4083](https://github.com/kubb-labs/kubb/pull/4083), [`95d93a7`](https://github.com/kubb-labs/kubb/commit/95d93a70c8021bc6aa912be412a3e21b37890bf0))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.10 — Sep 19, 2026

### @kubb/cli

#### Bug Fixes

- Show sponsor tips again for successful `kubb generate` runs and when starting a `kubb studio` session. ([#4077](https://github.com/kubb-labs/kubb/pull/4077), [`15c644e`](https://github.com/kubb-labs/kubb/commit/15c644e427dc7bc522bbf473eba4818bc4ac767c))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.9 — Sep 19, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Update the OpenAPI parser, upgrader, and unplugin dependencies. ([#4068](https://github.com/kubb-labs/kubb/pull/4068), [`d88ab19`](https://github.com/kubb-labs/kubb/commit/d88ab1989b222f8b1012ed046f10bf105139e3e9))

### @kubb/cli

#### Bug Fixes

- Scope Kubb Studio help by subcommand and reject flags passed to the wrong Studio command. ([#4068](https://github.com/kubb-labs/kubb/pull/4068), [`d88ab19`](https://github.com/kubb-labs/kubb/commit/d88ab1989b222f8b1012ed046f10bf105139e3e9))

### kubb

#### Bug Fixes

- Apply the same adapter, parser, and plugin defaults to programmatic `createKubb` builds as the CLI configuration. ([#4072](https://github.com/kubb-labs/kubb/pull/4072), [`4afe194`](https://github.com/kubb-labs/kubb/commit/4afe194a5d88e4ac59813564485e7542d633518c))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.8 — Sep 18, 2026

### @kubb/studio

#### Bug Fixes

- Carry an agent's organization slug through pairing and connecting, so a host can log and trace it
  alongside the agent's own slug.
  
  `PairingResult.agent` and the `studio:connected` hook context gain an optional
  `organizationSlug`, absent for a sandbox or global agent, which has none. `studio:connected` also
  gains `agentSlug`, refreshed on every connect so a rename in Studio shows up without a re-pair.
  Both fields are additive: a host built against an older type just ignores them. ([#4066](https://github.com/kubb-labs/kubb/pull/4066), [`eb5fa50`](https://github.com/kubb-labs/kubb/commit/eb5fa50fedf52a06349813fae039f562225ae240))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.7 — Sep 18, 2026

### @kubb/studio

#### Bug Fixes

- Fix a snapshot package's `package.json` pointing `main`/`module`/`exports['.']` at
  `dist/index.*` even when the generation had no top-level barrel, and add a wildcard
  `exports['./*']` so individual generated files stay importable by path. ([#4064](https://github.com/kubb-labs/kubb/pull/4064), [`d2ce0c4`](https://github.com/kubb-labs/kubb/commit/d2ce0c4af275d7bf89535e64fc0c6bdbfcfaecd1))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.6 — Sep 17, 2026

### @kubb/studio

#### Bug Fixes

- Replace the agent WebSocket command protocol with typed Cap'n Web RPC and remove the legacy JSON envelopes. Agents and Studio must upgrade together; mismatched versions cannot communicate. ([#4061](https://github.com/kubb-labs/kubb/pull/4061), [`f880342`](https://github.com/kubb-labs/kubb/commit/f880342c1dc80611cd4094ced72c7d53e7d46cb5))
- Fix generation and heartbeat lifecycle bugs left over from the Cap'n Web RPC cutover:
  
  - A dropped Studio connection now cancels the in-flight generation instead of letting it finish
    unwatched.
  - Two `startGeneration` calls arriving in the same tick can no longer both start a run.
  - A heartbeat ping that never settles (a half-open socket) now closes the session instead of
    hanging it indefinitely.
  - Removed an unreachable error path left over from the old JSON transport. ([#4061](https://github.com/kubb-labs/kubb/pull/4061), [`f880342`](https://github.com/kubb-labs/kubb/commit/f880342c1dc80611cd4094ced72c7d53e7d46cb5))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.5 — Sep 17, 2026

### @kubb/studio

#### Bug Fixes

- Stop holding a whole generation's output in memory for the life of a Studio session.
  
  `studio:files` and `studio:snapshot` used to read every generated file into one `Record<string,
  string>` the moment a run finished, and kept that map alive until the next generation. A run
  producing gigabytes of source meant the agent process held gigabytes in RAM, whether or not anyone
  ever opened a file or took a snapshot.
  
  The agent now keeps the live `Storage` a run wrote through, plus the list of paths it produced, and
  reads a file's content back from `Storage` only when `studio:files` or `studio:snapshot` actually
  asks for it. A path outside that list is refused before it reaches storage, so this changes nothing
  about what a session can read, only when the read happens. ([#4059](https://github.com/kubb-labs/kubb/pull/4059), [`351e3c9`](https://github.com/kubb-labs/kubb/commit/351e3c9f9822cfb7ffc5ac7d07517394a449f58e))
- Stop streaming generated source over the agent WebSocket by default. Reading it now needs
  `--allow-read` (or `KUBB_AGENT_ALLOW_READ=true`), matching the other four Studio permissions.
  
  Every `kubb studio` session used to send the full text of every generated file on
  `kubb:generation:end`, whether or not anyone in the browser opened one. A spec producing hundreds
  of files could put megabytes of source on the wire per run, and nothing gated it: `allowWrite`,
  `allowConfigEdit`, `allowInput`, and `allowExec` all cover what Studio may do _to_ a project, but
  reading generated output back was never one of the four.
  
  `kubb:generation:end` now carries nothing. Everything it used to carry moved somewhere better:
  
  - The list of generated files is on `kubb:build:end`, which already carried every path and fires
    earlier in a run. Its paths are now relative to the agent's root, matching every other path on
    the wire, where they used to be absolute.
  - The file count is on `kubb:generation:summary`, which already had it and was always the accurate
    number (`kubb:generation:end`'s old count went to 0 for a CI connection).
  - File contents are fetched on demand with a new `studio:files` command, which the browser sends
    when someone opens a file. The agent replies with `agent:files`, refusing unless `allowRead` was
    granted.
  - Peer dependency metadata, previously sent on every generation and round-tripped straight back
    into `studio:snapshot`, now travels with the `agent:snapshot` reply instead, since the CI
    snapshot flow is its only consumer. `studio:snapshot` takes `bundledDependencies` in place of
    `peerDependencies`.
  
  `--allow-read` is off by default everywhere, like every other permission. A sandbox or global
  agent is always granted it, since its output is the only thing it has:
  
  ```shell
  kubb studio --allow-read   # show generated files in the browser
  ```
  
  An older Studio instance talking to this version of the agent (or the reverse) can fail: a snapshot
  build errors because `bundledDependencies` and `peerDependencies` no longer line up between the two
  ends, and a plain session shows an empty editor with no file contents. Point `--url` at a Studio
  build that matches this version.
  
  The in-process `kubb:generation:end` hook (`kubb.hooks.hook('kubb:generation:end', ...)`, or a
  plugin's own listener) is unaffected. It still carries `config`, `storage`, `diagnostics`,
  `status`, `hrStart`, and `filesCreated`, exactly as before. Only the payload this event sends over
  the Studio WebSocket changed. ([#4059](https://github.com/kubb-labs/kubb/pull/4059), [`351e3c9`](https://github.com/kubb-labs/kubb/commit/351e3c9f9822cfb7ffc5ac7d07517394a449f58e))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.4 — Sep 16, 2026

### @kubb/studio

#### Bug Fixes

- Back off while polling a Studio job, so a long snapshot stops exhausting the API key rate limit.
  
  `waitForJob` polled `GET /api/jobs/{id}` every second, starting the instant the job was queued. The
  CLI's `kubb studio snapshot` waits up to 10 minutes by default, which is up to 600 requests against
  a budget of 100 per window. The window only resets after a whole window with no request, so a
  one-second poll could never escape the limit once it hit it, and every later call failed until the
  run gave up. The budget belongs to the organization key, so concurrent CI runs share it.
  
  The first poll now waits two seconds, since a job runs a generation and packs a tarball before it
  can possibly finish. From there the interval doubles to a 30 second ceiling, bringing a 10 minute
  wait down from 600 requests to 22. A 429 pushes the next poll out by the `tryAgainIn` Studio
  returns and never pulls it back in, and `retry: false` stops ofetch retrying a 429 with no delay. ([#4057](https://github.com/kubb-labs/kubb/pull/4057), [`52637b6`](https://github.com/kubb-labs/kubb/commit/52637b617207bd7e51e7f9d5c2220df9de0c4704))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.3 — Sep 16, 2026

### @kubb/studio

#### Bug Fixes

- The agent runtime now packs snapshot tarballs itself. A new `studio:snapshot` command builds the
  npm-installable tarball from the session's most recent generation and uploads it to a Studio
  endpoint, instead of Studio building the tarball on its own server. A snapshot request with no
  prior generation is refused.
  
  A CI connection also keeps generated files off every `kubb:generation:end` reply, since it has no
  UI to render them in. `kubb studio snapshot` and the Studio UI's "Create snapshot" button keep
  working as before, now backed by this protocol message. ([#4052](https://github.com/kubb-labs/kubb/pull/4052), [`19e9c2c`](https://github.com/kubb-labs/kubb/commit/19e9c2c70687f6440cd2d3e74d153edb64491d8d))
- The background reconnect loop's "Retrying connection" and "Reconnect attempt failed" lines, and
  the teardown notice `disconnect()` prints on the way out, now go through `console.error` instead
  of `console.info`/`console.log`, and only print when a host passes a `logLevel` above `silent` to
  `StudioSession`. Previously they always printed unconditionally, which a CI runner that only
  streams a child process's stderr live (such as `kubb-labs/action`) never surfaces, and which
  contradicted `installLogger`'s own "prints nothing when left out" default.
  
  `kubb studio` and `kubb studio snapshot` now pass their `--log-level` flag through, so these lines
  respect the same flag as the rest of the command's output. ([#4052](https://github.com/kubb-labs/kubb/pull/4052), [`19e9c2c`](https://github.com/kubb-labs/kubb/commit/19e9c2c70687f6440cd2d3e74d153edb64491d8d))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.2 — Sep 16, 2026

### @kubb/cli

#### Bug Fixes

- CLI flags are now kebab-case, matching the convention used by most command-line tools. ([#4046](https://github.com/kubb-labs/kubb/pull/4046), [`e5ecdda`](https://github.com/kubb-labs/kubb/commit/e5ecdda06acbd3b99c2716384b2a8ac56eedfad8))
  
  - `kubb generate --log-level` and `kubb generate --dry-run` replace `--logLevel` and `--dryRun`.
  - `kubb studio --allow-write`, `--allow-config-edit`, `--allow-input`, and `--allow-exec` replace
    `--allowWrite`, `--allowConfigEdit`, `--allowInput`, and `--allowExec`.
  - `kubb init --dry-run` replaces `--dryRun`.
  
  To upgrade, replace any camelCase flag in a script or CI job with its kebab-case name. The CLI
  now rejects an unrecognized flag with an error instead of silently ignoring it.
  
  ```bash
  # Before
  kubb studio --allowWrite --allowExec
  
  # After
  kubb studio --allow-write --allow-exec
  ```

### @kubb/studio

#### Bug Fixes

- Renamed the `studio:ping` heartbeat reply to `studio:pong`, matching the ping/pong pattern
  `agent:ping` already implies (`StudioPingMessage` is now `StudioPongMessage`,
  `isStudioPingMessage` is now `isStudioPongMessage`). This is a wire-protocol change: an agent
  running an older `@kubb/studio` and a Studio running the new one won't recognize each other's
  heartbeat reply. Update both sides together.
  
  Also documented the full `studio:`/`agent:` message table in `packages/studio/src/protocol/index.ts`,
  including why `studio:generate` has no dedicated `agent:generate` reply (its result rides the
  `agent:data`/`kubb:generation:end` event stream instead, unlike `studio:save`/`studio:snapshot`,
  which reply directly). ([#4053](https://github.com/kubb-labs/kubb/pull/4053), [`76dd283`](https://github.com/kubb-labs/kubb/commit/76dd283169ac312c269c398bee64944eee6f5b05))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.1 — Sep 15, 2026

### @kubb/core

#### Bug Fixes

- Report duplicate barrel exports instead of emitting an invalid barrel. ([#4043](https://github.com/kubb-labs/kubb/pull/4043), [`2aad826`](https://github.com/kubb-labs/kubb/commit/2aad826b4f70cd7a82c30c8d6323c4fc7664848c))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.3.0 — Sep 15, 2026

### @kubb/core

#### Features

- Add an opt-in HTML report with generated files, plugin timings, and diagnostics. ([#4041](https://github.com/kubb-labs/kubb/pull/4041), [`be705de`](https://github.com/kubb-labs/kubb/commit/be705de4279b0fa691e1b1d5ef001ad515b4bafc))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.2.8 — Sep 15, 2026

### @kubb/cli

#### Bug Fixes

- Add `kubb studio snapshot` to generate and publish a Kubb Studio snapshot from any CI, not only GitHub Actions. ([#4038](https://github.com/kubb-labs/kubb/pull/4038), [`4cd9f5e`](https://github.com/kubb-labs/kubb/commit/4cd9f5e311e5dc6edb14287c13db0a5466b4e892))
  
  - Registers or reuses a CI agent, connects it, queues a snapshot job, and polls until the tarball is ready.
  - Reads the organization CI API key from `--token` or `KUBB_TOKEN`.
  - Detects the calling CI (GitHub Actions, GitLab CI, Bitbucket Pipelines, CircleCI) to reuse one agent per pull or merge request, or takes an explicit `--id` on any other CI.
  - Prints a summary, or one JSON object with `--json` for a script to read.
  - `@kubb/studio` now also exports `createAgent` and `machineTokenFrom`, so a host can register a CI agent without hand-rolling the request.
  
  ```shell
  KUBB_TOKEN=$KUBB_TOKEN kubb studio snapshot --json
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.2.7 — Sep 15, 2026

### @kubb/cli

#### Bug Fixes

- Create a separate Kubb Studio agent connection for each project directory while reusing the same agent within that directory. ([`af87dbc`](https://github.com/kubb-labs/kubb/commit/af87dbcc8bd77daabfa1ceb57f17366c83aab9d1))

### @kubb/studio

#### Bug Fixes

- Add `createJob` and `waitForJob` for Studio's async `/api/jobs` endpoints. ([#4035](https://github.com/kubb-labs/kubb/pull/4035), [`5382ff0`](https://github.com/kubb-labs/kubb/commit/5382ff06d685beb03f805e1a5dce4bba37aecb7d))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.2.6 — Sep 14, 2026

### @kubb/studio

#### Bug Fixes

- Add job ID correlation to Studio commands and streamed agent events. ([`0a1e553`](https://github.com/kubb-labs/kubb/commit/0a1e5537c5d1425af22081a04e51462e78baa947))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.2.5 — Sep 14, 2026

### @kubb/studio

#### Bug Fixes

- Add a `studio:ready` acknowledgement so a host can tell "the socket is open" apart from "Studio has registered this connection and will dispatch jobs to it".
  
  A connected socket announces itself with `agent:connect` but never waited for a reply, so a job could arrive at Studio moments before the agent was actually registered. `StudioSession` now waits up to 10 seconds for `studio:ready` after sending that handshake and fires a new `studio:ready` hook once it lands, warning instead of failing if an older Studio never sends one. `kubb studio` prints `✓ Ready to receive jobs` once it does. ([#4028](https://github.com/kubb-labs/kubb/pull/4028), [`b93eb64`](https://github.com/kubb-labs/kubb/commit/b93eb640264f2905cf9b47e73c5f3c957938240e))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.2.4 — Sep 14, 2026

### @kubb/studio

#### Bug Fixes

- Report the package a plugin ships from, so `plugin-ts` reaches Studio as `@kubb/plugin-ts` while a third-party plugin keeps its own name.
  
  The connect payload scoped every plugin name under `@kubb/`, which claimed a third-party plugin as one of Kubb's. It now follows the same rule the dependency check already used. ([#4026](https://github.com/kubb-labs/kubb/pull/4026), [`628c98b`](https://github.com/kubb-labs/kubb/commit/628c98b012cb9b1f91201c7c071fb66c4283f511))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.2.3 — Sep 13, 2026

### @kubb/cli

#### Bug Fixes

- `kubb generate --watch` now works with URL inputs. A remote document emits no filesystem events, so watch mode polls the URL (every 2 seconds) and regenerates when the response body changes. Each poll request times out after 10 seconds, so a hung server never stalls the watcher. An unreachable server is reported once per outage and polling continues. After recovery, a rebuild only happens when the document actually changed, unless the server was already down at startup, in which case the first successful poll regenerates so the output catches up. Previously `--watch` was silently ignored for URL inputs and the CLI exited after a single build. ([#4022](https://github.com/kubb-labs/kubb/pull/4022), [`5f4fd20`](https://github.com/kubb-labs/kubb/commit/5f4fd2006e828838d221e46588440aaf6705bd38))

### @kubb/studio

#### Bug Fixes

- Report installed peer dependency versions and missing dependencies with each generation result. ([#4021](https://github.com/kubb-labs/kubb/pull/4021), [`6187109`](https://github.com/kubb-labs/kubb/commit/6187109c97bd00d4cf17234b7383a43e84d4b71e))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle), [@tachirodriguez](https://github.com/tachirodriguez)

## v5.2.2 — Sep 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- A `oneOf`/`anyOf` without a declared OpenAPI `discriminator` now infers one when a property
  carries a distinct single literal value on every branch. `UnionSchemaNode.discriminatorPropertyName`
  is set from that inference, so every printer that narrows on it (`plugin-zod`, `plugin-faker`)
  picks it up without reimplementing the same scan. ([#4019](https://github.com/kubb-labs/kubb/pull/4019), [`c89f215`](https://github.com/kubb-labs/kubb/commit/c89f215e942a8b21294f7f35d83040cf10db951c))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.2.1 — Sep 10, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Keep a binary response body under `application/octet-stream` typed as a blob instead of falling
  back to `emptySchemaType`. ([#4013](https://github.com/kubb-labs/kubb/pull/4013), [`dd9a902`](https://github.com/kubb-labs/kubb/commit/dd9a902b310b14be77560c79b131f2f08e182727))

### @kubb/core

#### Bug Fixes

- Add a `kubb.dev/sponsors` entry to each published package's `funding` field, alongside the
  existing GitHub Sponsors and Open Collective links. ([#4007](https://github.com/kubb-labs/kubb/pull/4007), [`b063738`](https://github.com/kubb-labs/kubb/commit/b06373881532b71c9316600eaf40f096484fdb51))

### @kubb/studio

#### Bug Fixes

- Trim `@kubb/studio`'s public API to what the `kubb studio` CLI command and the Docker agent
  actually use.
  
  - Removed the unused hook context types `StudioCommandStartContext`, `StudioCommandEndContext`,
    `StudioConnectingContext`, `StudioDisconnectedContext`, `StudioErrorContext`, and
    `StudioWarnContext` from the package's root export. `StudioConnectedContext` stays exported.
    Hook payloads for `studio:connecting`, `studio:command:start`, `studio:command:end`,
    `studio:disconnected`, `studio:warn`, and `studio:error` still type-check through
    `Hookable<KubbHooks>['hook']`, since the underlying types are still declared, just no longer
    importable by name.
  - Removed `ConnectionOutcome` and `TokenRejection` from the root export. Both stay inferable from
    `runConnection`'s return value and `onTokenRejected` callback.
  
  Neither the CLI nor the Docker agent imports any of these by name, so this does not change their
  behavior. A consumer that did import one of them by name gets the same type through inference at
  the call site instead, such as `runConnection`'s return value or a `hooks.hook('studio:warn', ...)`
  callback's parameter. ([#4012](https://github.com/kubb-labs/kubb/pull/4012), [`109abe8`](https://github.com/kubb-labs/kubb/commit/109abe8a05d43cca35e93571456de882acff61e6))

### Contributors

Thanks to everyone who contributed to this release:

[@ghettoDdOS](https://github.com/ghettoDdOS), [@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.2.0 — Sep 9, 2026

### @kubb/adapter-oas

#### Bug Fixes

- [`5ccc52c`](https://github.com/kubb-labs/kubb/commit/5ccc52cad88cc7aa6943c96105f0ec6d6b2d4106) - Bump `@readme/openapi-parser` to v8. Spec validation behavior is unchanged. ([`5ccc52c`](https://github.com/kubb-labs/kubb/commit/5ccc52cad88cc7aa6943c96105f0ec6d6b2d4106))

### @kubb/ast

#### Features

- Add utilities for resolving object properties through references and intersections and for reading
  literal values from enum schemas. Plugin authors can use these utilities to handle discriminated
  unions without implementing their own schema traversal. ([#3989](https://github.com/kubb-labs/kubb/pull/3989), [`a2b5924`](https://github.com/kubb-labs/kubb/commit/a2b59246e2d26b04da4e0152f92423994f37623c))

### @kubb/cli

#### Bug Fixes

- `kubb init` and `kubb generate --watch` now print plain lines when the terminal cannot carry
  clack's gutter, such as a piped run or CI. They wrote box-drawing and cursor escapes into the
  output before. Spinner steps print as lines there instead of disappearing with the animation. ([#3983](https://github.com/kubb-labs/kubb/pull/3983), [`d1b123e`](https://github.com/kubb-labs/kubb/commit/d1b123e68c62cd7aac146aaa2079badfd1c4a234))
- `kubb mcp` and `kubb validate` now load `@kubb/mcp` and `@kubb/adapter-oas` only when their
  commands run. Every other command, including `kubb --help`, no longer touches either optional peer. ([#3968](https://github.com/kubb-labs/kubb/pull/3968), [`0e4dc40`](https://github.com/kubb-labs/kubb/commit/0e4dc4073c10ae53d98b5619cd2b4fa9e2622d9f))

### @kubb/core

#### Bug Fixes

- Moved shared-utility logic used by only one package out of `@internals/utils` and into that
  package (`@kubb/core`, `@kubb/cli`, `@kubb/kit`). No public API or behavior changed. ([#3968](https://github.com/kubb-labs/kubb/pull/3968), [`0e4dc40`](https://github.com/kubb-labs/kubb/commit/0e4dc4073c10ae53d98b5619cd2b4fa9e2622d9f))

### @kubb/studio

#### Features

- Add the Kubb Studio CLI for connecting a local Kubb project to Kubb Studio. ([#3972](https://github.com/kubb-labs/kubb/pull/3972), [`0cd4c7b`](https://github.com/kubb-labs/kubb/commit/0cd4c7b5033833f9a0db2935fc25a575daecf058))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.1.0 — Sep 3, 2026

### @kubb/adapter-oas

#### Features

- Let `dateType` set `date-time`, `date`, and `time` independently, instead of one value driving all three
  
  Pass an object to represent timestamps as a JS `Date` while keeping date-only and time-only fields as strings, since `Date` cannot round-trip those without inventing a timezone.
  
  ```ts
  adapterOas({
    dateType: {
      dateTime: 'date',
      date: 'string',
      time: 'string',
    },
  })
  ```
  
  The scalar form (`dateType: 'date'`) still applies one value to all three formats. ([#3957](https://github.com/kubb-labs/kubb/pull/3957), [`9fca8e9`](https://github.com/kubb-labs/kubb/commit/9fca8e9ba16f05f29c852123c8696f7b6036c4a9))

#### Bug Fixes

- Explicit `types` fields for each package.json `exports` entry, so that it works with tsconfig.json `moduleResolution: 'bundler'` ([#3964](https://github.com/kubb-labs/kubb/pull/3964), [`be4cd17`](https://github.com/kubb-labs/kubb/commit/be4cd1770a34f547d1f1f60bd165c4228fef5053))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.0.6 — Sep 2, 2026

### @kubb/cli

#### Bug Fixes

- Adds `--dryRun` to `generate` and `init` to preview a run without writing files, installing packages, formatting, linting, or running post-generate commands. When an AI coding agent runs the CLI, `generate` now uses the plain logger instead of the interactive one, and anonymous telemetry records the agent's name. ([#3951](https://github.com/kubb-labs/kubb/pull/3951), [`9849de3`](https://github.com/kubb-labs/kubb/commit/9849de3387ccfdb4e29c92e42e1e0429f3325c83))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.0.5 — Aug 31, 2026

### @kubb/core

#### Bug Fixes

- [`2869e6d`](https://github.com/kubb-labs/kubb/commit/2869e6d390265835436e9bd5702852f7c8bb8209) - Avoids duplicate filesystem reads during generated file writes and uses native Node.js promise timers in asynchronous tests. ([`2869e6d`](https://github.com/kubb-labs/kubb/commit/2869e6d390265835436e9bd5702852f7c8bb8209))

## v5.0.4 — Aug 28, 2026

### unplugin-kubb

#### Bug Fixes

- Move `unplugin-kubb` past its squatted npm version range.

  Versions 5.0.1 through 5.0.30 were already published on npm from `unplugin-kubb`'s
  pre-monorepo history and depend on kubb v4, so the package's version was set directly to
  5.0.31 to clear that range. This changeset picks up from that 5.0.31 baseline and puts
  `unplugin-kubb` back through the normal release process, independent of `kubb` and `@kubb/*`. ([#3940](https://github.com/kubb-labs/kubb/pull/3940), [`b45071e`](https://github.com/kubb-labs/kubb/commit/b45071e996d6607c62eaa31c88cc47ab2b5243c5))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.0.3 — Aug 27, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Keep every discriminator mapping key that targets the same schema, and apply the discriminant to children declared with `allOf` ([#3929](https://github.com/kubb-labs/kubb/pull/3929), [`58d9625`](https://github.com/kubb-labs/kubb/commit/58d96255713042eadefe352103aa517661025297))

### Contributors

Thanks to everyone who contributed to this release:

[@xeoneux](https://github.com/xeoneux)

## v5.0.2 — Aug 24, 2026

### @kubb/kit

#### Bug Fixes

- Fix `Url.toPath` producing route masks that `path-to-regexp` (used by MSW/Express) rejects or misparses:
  
  - A parameter name starting with a character outside `[A-Za-z0-9_]` (e.g. `{$id}`) now sanitizes to a safe capture name instead of keeping the disallowed character.
  - Distinct parameter names that normalize to the same identifier (e.g. `{group-id}` and `{group.id}`) are now deduplicated with an incrementing suffix (`groupId`, `groupId2`) instead of producing two identically named captures. ([#3922](https://github.com/kubb-labs/kubb/pull/3922), [`56a072c`](https://github.com/kubb-labs/kubb/commit/56a072c036e2b5d44fb8ac278ebd0800c583975a))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.0.1 — Aug 21, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Fix an OpenAPI 3.1 multi-type array collapsing to one type when paired with `format`. `type: ["null", "integer", "string"], format: "int32"` generated `integer | null`, dropping `string`. The multi-type rule now runs before `format`, so each type parses on its own. ([#3916](https://github.com/kubb-labs/kubb/pull/3916), [`3d0098c`](https://github.com/kubb-labs/kubb/commit/3d0098c51be704557f735ec09d50a43218f808dc))
- Fix an OpenAPI 3.1 multi-type array dropping its other types when `null` came first. `type: ["null", "string"]` generated `null` instead of `string | null`, while `type: ["string", "null"]` generated the right type, so the output depended on the order the types happened to be written in. The normalized type now takes the first non-`null` entry, and `type: ["null"]` stays a null schema. ([#3912](https://github.com/kubb-labs/kubb/pull/3912), [`331558e`](https://github.com/kubb-labs/kubb/commit/331558ef615cdd1b6a4701c3c67176ed46370771))

### @kubb/cli

#### Bug Fixes

- Bump `verkit` to 0.4.0 and `@tmcp/transport-stdio` to 0.5.0. ([#3909](https://github.com/kubb-labs/kubb/pull/3909), [`77e95a7`](https://github.com/kubb-labs/kubb/commit/77e95a7ca0ee8c2e9bec5be474205e97bce0a54b))

### @kubb/kit

#### Bug Fixes

- Fix `Url.toPath` producing an invalid Express-style route for a hyphenated path parameter (e.g. `{point-id}` became `:point-id`). `path-to-regexp` treats a hyphen as ending the parameter name, so the generated MSW handler matched `:point` followed by a literal `-id` and rejected valid values. `Url.toPath` now camelCases the parameter name the same way `Url.toTemplateString` already does, so `{point-id}` becomes `:pointId`. ([#3895](https://github.com/kubb-labs/kubb/pull/3895), [`bf9bdc8`](https://github.com/kubb-labs/kubb/commit/bf9bdc823a2fe06225d2a01b93caa618372e6c6b))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.0.0

Kubb v5 rebuilds code generation around adapters, a universal AST, parsers, and storage, and generates code up to 5.4x faster than v4. Config gets shorter, generated client calls change shape, and plugins move to their own repo ([kubb-labs/plugins](https://github.com/kubb-labs/plugins)).

Read the [release blog post](https://kubb.dev/blog/v5) for the highlights, and the [migration guide](https://kubb.dev/docs/5.x/how-to/migration) for the full, per-package breaking-change list and upgrade steps.

For prior releases, see [GitHub Releases](https://github.com/kubb-labs/kubb/releases).
