---
title: Changelog
description: Track all updates, features, and improvements to Kubb
layout: doc
sidebar: false
pageClass: changelog
outline: 2
---

# Changelog

## v5.46.1 — Jan 1, 2027

### @kubb/core

#### Bug Fixes

- `require('@kubb/core')` works again. Every `generate()` call from the CommonJS build reported `pretty_ms.default is not a function`. ([#5289](https://github.com/kubb-labs/kubb/pull/5289))

### @kubb/cli

#### Bug Fixes

- `run()` from `require('@kubb/cli')` works again. It threw an error in the CommonJS build. Loading either package with `import` was not affected. ([#5289](https://github.com/kubb-labs/kubb/pull/5289))

## v5.46.0 — Jan 1, 2027

### @kubb/kit

#### Features

- Report a problem from a plugin with only a message, and Kubb adds the name of the plugin. `Diagnostics.warn('...')` and `Diagnostics.info('...')` report and continue. `Diagnostics.error('...')` also continues, and the build fails at the end. The same code runs on v6. ([#5283](https://github.com/kubb-labs/kubb/pull/5283))
- `throw new Diagnostics.Error('...')` accepts only a message too, and stops the plugin right away. The object form still works. ([#5283](https://github.com/kubb-labs/kubb/pull/5283))
- Pass `code`, `help`, `location`, or `cause` as an optional second argument to any of these. ([#5283](https://github.com/kubb-labs/kubb/pull/5283))
- `ctx.warn()` is deprecated and keeps working in v5. Use `Diagnostics.warn()`. In place of the deprecated `ctx.error()` and `ctx.info()`, you can now use `Diagnostics.error()` and `Diagnostics.info()`. ([#5283](https://github.com/kubb-labs/kubb/pull/5283))

### @kubb/core

#### Features

- The `DiagnosticError` export is deprecated. Use `Diagnostics.Error`, which is the same class. ([#5283](https://github.com/kubb-labs/kubb/pull/5283))

## v5.45.8 — Jan 1, 2027

These APIs are deprecated. They keep working in v5, and v6 removes them.

### unplugin-kubb

#### Features

- The bundler imports, such as `unplugin-kubb/vite`, are deprecated. Use the same import from `kubb`, such as `kubb/vite`. ([#5270](https://github.com/kubb-labs/kubb/pull/5270))
- `applyDefaults` is deprecated. Use `defineConfig` from `kubb/config`, which fills in the same defaults. ([#5270](https://github.com/kubb-labs/kubb/pull/5270))

### @kubb/kit

#### Features

- `provides` in a plugin is deprecated. Read the other plugin by its name with `ctx.from(name)`. ([#5270](https://github.com/kubb-labs/kubb/pull/5270))
- `ctx.plugins` is deprecated. Use `ctx.getPlugin(name)`, or `ctx.config.plugins` for the list. ([#5270](https://github.com/kubb-labs/kubb/pull/5270))
- `ctx.error()` and `ctx.info()` are deprecated. Throw a `Diagnostics.Error`, or call `Diagnostics.report` to continue. ([#5270](https://github.com/kubb-labs/kubb/pull/5270))
- `createRenamer` and `Renamer` are deprecated. Resolver names are already unique in a file. Keep your own `Set` for other names. ([#5270](https://github.com/kubb-labs/kubb/pull/5270))
- `text.dedent` is deprecated. Kubb removes common leading whitespace when it prints a file. ([#5270](https://github.com/kubb-labs/kubb/pull/5270))
- `isExtensionManifest` and `manifestProblems` are deprecated. The Kubb CLI and the registry check a manifest. ([#5270](https://github.com/kubb-labs/kubb/pull/5270))

### @kubb/renderer-jsx

#### Features

- `Jsx` is deprecated. Put the string in `Function` or `Raw` without `Jsx`. ([#5270](https://github.com/kubb-labs/kubb/pull/5270))

### @kubb/ast

#### Features

- `JsxNode` and `createJsx` are deprecated. Use `TextNode` and `createText`. ([#5270](https://github.com/kubb-labs/kubb/pull/5270))

## v5.45.7 — Dec 31, 2026

### @kubb/core

#### Features

- Add `placeholder` and `multiline` to the `options` entries of `kubb-extension.json`. Kubb Studio shows `placeholder` as an example in an empty `text`, `number`, or `list` field, and `multiline` gives a `text` option a field for several lines, such as a file banner. See [Option entries](/docs/5.x/reference/kit/manifest#option-entries). ([#5197](https://github.com/kubb-labs/kubb/pull/5197))
- `provides`, `requires`, and `media` in `kubb-extension.json` are deprecated. They work until v6, which ignores them. Use `dependencies` for an extension that must be in the config, and `optionalDependencies` when any one of several is enough. See [Ready for v6](/docs/5.x/reference/deprecations#ready-for-v6). ([#5197](https://github.com/kubb-labs/kubb/pull/5197))

### @kubb/adapter-oas

#### Features

- Kubb Studio shows an example value in the empty Content Type and Server Index fields. ([#5197](https://github.com/kubb-labs/kubb/pull/5197))

## v5.45.6 — Dec 30, 2026

### @kubb/core

#### Bug Fixes

- Keep the user name and password of a URL out of error output. Before, a spec URL such as `https://user:password@example.com/openapi.yaml` was printed in full when Node.js refused it. ([#5168](https://github.com/kubb-labs/kubb/pull/5168))

### @kubb/kit

#### Bug Fixes

- Leave the query string of a spec URL out of the `Source` line that `output.defaultBanner: 'full'` adds to generated files. If you committed files with a token in that line, replace the token. ([#5168](https://github.com/kubb-labs/kubb/pull/5168))

### @kubb/cli

#### Bug Fixes

- Hide the query string and password of a spec URL in the `kubb generate` output. ([#5168](https://github.com/kubb-labs/kubb/pull/5168))

## v5.45.5 — Dec 30, 2026

### @kubb/core

#### Features

- Add the hooks `kubb:plugins:start` and `kubb:plugins:done`. Use them in place of `kubb:build:start` and `kubb:plugins:end`, which v6 removes. ([#5158](https://github.com/kubb-labs/kubb/pull/5158))
- `kubb:file:processed` passes the printed text as `file.text`. It replaces `source`. ([#5158](https://github.com/kubb-labs/kubb/pull/5158))
- All hooks except these three are deprecated and work until v6, and so are `addHooks()` and `printSummary()`. Your editor shows a hint where you use one. ([#5158](https://github.com/kubb-labs/kubb/pull/5158))
- `isAggregation` in a `banner` or `footer` function is deprecated. It is always `false`, and v6 removes it. See [Deprecations](/docs/5.x/reference/deprecations#kubb-core). ([#5153](https://github.com/kubb-labs/kubb/pull/5153))

### @kubb/kit

#### Features

- A plugin that sets `hooks` reports a [`KUBB_DEPRECATED`](/docs/5.x/reference/diagnostics#kubb-deprecated) warning, because v6 refuses it. The hooks still run in v5. To add files after every plugin ran, return [`finalize`](/docs/5.x/reference/kit/plugins#finalize) from `setup`. ([#5158](https://github.com/kubb-labs/kubb/pull/5158))

#### Bug Fixes

- Fix the type error on `output.barrel` in a plugin that imports only `kubb/kit`. ([#5153](https://github.com/kubb-labs/kubb/pull/5153))

### @kubb/cli

#### Bug Fixes

- Keep the password and query string of a URL out of error output when the password holds a quote and an `@`. ([#5167](https://github.com/kubb-labs/kubb/pull/5167))

### @kubb/studio

#### Features

- `studio:disconnected` passes `retryDelayMs`, the wait before the next try. It replaces `studio:reconnecting`, which is deprecated. ([#5158](https://github.com/kubb-labs/kubb/pull/5158))
- Export `formatFileRow` from `@kubb/studio/protocol`. The export of `@kubb/core` is deprecated. ([#5158](https://github.com/kubb-labs/kubb/pull/5158))

## v5.45.4 — Dec 30, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Follow a `$ref` that points at another `$ref`. Before, a parameter, request body, response, header or path item behind such an alias was left out of the generated code without a message. ([#5149](https://github.com/kubb-labs/kubb/pull/5149))

## v5.45.3 — Dec 29, 2026

### @kubb/core

#### Features

- Add `output.write: false` to generate without writing to your project. Each file in the result of `generate()` then has its printed source as `text`. It replaces `storage: memoryStorage()`. See [`output.write`](/docs/5.x/reference/configuration#outputwrite). ([#5138](https://github.com/kubb-labs/kubb/pull/5138))
- Add `generate({ throwOnError: true })`, which throws an `AggregateError` when a run fails. It replaces `build()`, and `generate({ throwOnError: false })` replaces `safeBuild()`. Unlike those two, `generate()` also runs `output.format`, `output.lint` and `output.postGenerate`. ([#5138](https://github.com/kubb-labs/kubb/pull/5138))
- `storage` and the storage factories, `build()`, `safeBuild()`, `setup()` of `createKubb()`, and `hooks` and `enforce` on a plugin are deprecated and work until v6. See [Ready for v6](/docs/5.x/reference/deprecations#ready-for-v6). ([#5138](https://github.com/kubb-labs/kubb/pull/5138))

### @kubb/kit

#### Features

- Return `finalize` from the `setup` of a plugin to add files after every plugin ran, such as an index or a manifest. It replaces a `kubb:plugins:end` listener. See [`finalize`](/docs/5.x/reference/kit/plugins#finalize). ([#5138](https://github.com/kubb-labs/kubb/pull/5138))
- Add `ctx.plugins`, which lists every plugin of the build. ([#5138](https://github.com/kubb-labs/kubb/pull/5138))

## v5.45.2 — Dec 29, 2026

### @kubb/core

#### Breaking Changes

- Kubb prints `.ts`, `.js`, `.tsx` and `.jsx` files itself, so parsers are deprecated. `parsers: [parserTs()]` with `@kubb/parser-ts` 5.45 still works until Kubb v6: Kubb reads each parser's `extension` as [`output.extension`](/docs/5.x/reference/configuration#outputextension) and reports `KUBB_DEPRECATED`. Kubb no longer calls a parser's `match` or `parse`, and `@kubb/parser-ts` gets no new releases. See [Deprecated: parsers](/docs/5.x/reference/deprecations#removed-parsers). ([#5119](https://github.com/kubb-labs/kubb/pull/5119))

## v5.45.1 — Dec 29, 2026

### @kubb/core

#### Features

- `defineRenderer`, `createRenderer`, `Renderer`, `RendererFactory` and `renderer` in `ctx.dispatch()` are deprecated and work until v6. Return JSX or `FileNode`s from a template. See [Deprecations](/docs/5.x/reference/deprecations#kubb-core). ([#5113](https://github.com/kubb-labs/kubb/pull/5113))

### @kubb/kit

#### Bug Fixes

- A plugin that uses a deprecated [plugin API](/docs/5.x/reference/deprecations#plugin-setup) no longer gets a `KUBB_DEPRECATED` warning. The API works until v6. If the warning stays, a plugin still uses `@kubb/kit` 5.45.0: update `kubb` and `@kubb/*` together. ([#5115](https://github.com/kubb-labs/kubb/pull/5115))
- A template that returns a `FileNode` gets a relative path for an import from `ctx.from()`, as JSX does. ([#5113](https://github.com/kubb-labs/kubb/pull/5113))
- A generator with `renderer: null` that returns JSX writes its files. Before, it logged a warning and wrote nothing. ([#5113](https://github.com/kubb-labs/kubb/pull/5113))
- An import of a schema that the plugin leaves out, such as with `exclude`, points at the folder its `override` sets. Before, it pointed at the base output folder of the plugin. ([#5112](https://github.com/kubb-labs/kubb/pull/5112))

### @kubb/renderer-jsx

#### Features

- Add `renderJsx(element)`, which returns the files of a JSX element. It replaces `jsxRenderer`, which works until v6. See [`renderJsx()`](/docs/5.x/reference/jsx#renderjsx). ([#5113](https://github.com/kubb-labs/kubb/pull/5113))

## v5.45.0 — Dec 28, 2026

### @kubb/core

#### Features

- Read the source document, such as the bundled OpenAPI document, in the `setup` of a plugin: `setup(options, { document })`. It replaces the deprecated `adapter.document`. See [Setup context](/docs/5.x/reference/kit/plugins#setup-context). ([#5090](https://github.com/kubb-labs/kubb/pull/5090))
- Add `defineRenderer`. It replaces `createRenderer`, which still works until v6. See [Deprecations](/docs/5.x/reference/deprecations#kubb-core). ([#5077](https://github.com/kubb-labs/kubb/pull/5077))

#### Bug Fixes

- A config that lists an adapter or parser without calling it, such as `adapterOas` in place of `adapterOas()`, fails with `KUBB_INVALID_PLUGIN_OPTIONS`. ([#5077](https://github.com/kubb-labs/kubb/pull/5077))
- The `duration` of a plugin, in `kubb:plugin:end` and in the `--verbose` timings, covers only its own hooks. Before, every plugin reported about the time of all plugins together. ([#5101](https://github.com/kubb-labs/kubb/pull/5101))
- Kubb checks every field of `kubb-extension.json` by the rules of its JSON Schema, and skips a manifest that breaks one. Before, it accepted some that the schema refuses, such as an empty `displayName`, or an `icon` that is not an object. An unknown key in an `options` entry is still ignored. See [Manifest validation](/docs/5.x/reference/kit/manifest#manifest-validation). ([#5109](https://github.com/kubb-labs/kubb/pull/5109))

### @kubb/kit

#### Features

- Add `assertTree(node)` to check the tree an adapter returns, such as for a ref to a missing schema. See [Test an adapter](/docs/5.x/reference/kit/adapters#test-an-adapter). ([#5073](https://github.com/kubb-labs/kubb/pull/5073))
- Add `snapshotTree(node)` to turn that tree into a short object for a snapshot test. ([#5073](https://github.com/kubb-labs/kubb/pull/5073))
- Write an adapter with only `match` and `parse` (experimental). Kubb reads the spec and bundles its `$ref`s. See [Adapter definition](/docs/5.x/reference/kit/adapters#adapter-definition). ([#5076](https://github.com/kubb-labs/kubb/pull/5076))
- Define a parser with `setup`, `match`, `parse` and `print` directly on `defineExtension`, like a plugin and an adapter. This replaces `build` and `defineParser`: move what `build` returned to the definition. `match` replaces `extNames`. Parsers are now deprecated; see [Deprecated: parsers](/docs/5.x/reference/deprecations#removed-parsers). ([#5077](https://github.com/kubb-labs/kubb/pull/5077))
- Add `defineStorage` and `definePrinter`, named like `defineExtension`. They replace `createStorage` and `createPrinter`, which still work until v6. ([#5077](https://github.com/kubb-labs/kubb/pull/5077))
- Type an adapter with `AdapterType`, like `PluginType` for a plugin. It replaces `AdapterFactoryOptions`, which is deprecated. ([#5076](https://github.com/kubb-labs/kubb/pull/5076))
- An adapter or a parser defined with `build`, `createAdapter` or `defineParser` still works until v6. Each build then reports one [`KUBB_DEPRECATED`](/docs/5.x/reference/diagnostics#kubb-deprecated) warning for it. See [Deprecations](/docs/5.x/reference/deprecations#kubb-core). ([#5104](https://github.com/kubb-labs/kubb/pull/5104))
- `setup` of a plugin returns one object with its `options`, `resolver`, `macros`, `printer`, `templates`, `provides` and `files`. See [Plugin parts](/docs/5.x/reference/kit/plugins#plugin-parts). ([#5105](https://github.com/kubb-labs/kubb/pull/5105))
- `addTemplate`, `addGenerator`, `setResolver`, `addMacro`, `setMacros`, `setPrinter`, `provide`, `setOptions`, `injectFile`, and returning the options without `options` are deprecated and work until v6. Each build reports one [`KUBB_DEPRECATED`](/docs/5.x/reference/diagnostics#kubb-deprecated) warning per plugin that uses them. See [Plugin setup](/docs/5.x/reference/deprecations#plugin-setup). ([#5105](https://github.com/kubb-labs/kubb/pull/5105))
- Read the build through `ctx` in more places. Every hook gets it as its last argument, after setup with `ctx.getResolver(name)`. The printer factory gets `ctx.from(source)`, which its handlers can use, and `resolver` in `provides` gets the plugin's own resolver. A hook that is a function with rest parameters, such as `console.warn`, receives `ctx` too. See [Context](/docs/5.x/reference/kit/context). ([#5106](https://github.com/kubb-labs/kubb/pull/5106))
- `useKubb`, `tryUseKubb`, `useConfig`, `useOptions`, `requirePlugin`, `getResolver`, `memo(key, fn)`, `memo.get`, `memo.set`, `memo.has`, `file`, `from`, `withContext`, `kubbContext` and the `renderer` option are deprecated and work until v6, and so does `this` as the build context. The one `KUBB_DEPRECATED` warning per plugin names all but `this`. See [Reading the build](/docs/5.x/reference/deprecations#reading-the-build). ([#5106](https://github.com/kubb-labs/kubb/pull/5106))
- `Resolver.merge` skips `null` and `undefined`, so a plugin passes the user's option as it is: `Resolver.merge(resolverTs, options.resolver)`. A list in a plugin's `resolver` option is deprecated. It works until v6 and reports `KUBB_DEPRECATED`. ([#5105](https://github.com/kubb-labs/kubb/pull/5105))
- `setup` of an adapter and a parser returns the resolved options as `{ options }`, like a plugin. Kubb merges them onto the user's options. Without a return, the extension keeps the user's options. ([#5105](https://github.com/kubb-labs/kubb/pull/5105))
- Add `options(node)` to `ctx.from(plugin)`, to read the options a plugin writes a schema or operation with. See [`from`](/docs/5.x/reference/kit/templates#from). ([#5102](https://github.com/kubb-labs/kubb/pull/5102))
- `resolver.imports`, and `imports` in a resolver override, are deprecated and work until v6. The printer handler that prints a schema name now also imports it, with `this.import`. The `KUBB_DEPRECATED` warning of the plugin names it. See [Schema imports](/docs/5.x/reference/deprecations#schema-imports). ([#5108](https://github.com/kubb-labs/kubb/pull/5108))
- `ctx.from()` keeps the import of a schema that the current plugin's own `include` or `exclude` leaves out, since another run can write that file. Before, the import was `null`. ([#5108](https://github.com/kubb-labs/kubb/pull/5108))

#### Bug Fixes

- A file imports a schema from the file an `override` writes it to, also in other plugins. This covers the schemas that an `override` or `include` entry reaches through a reference. ([#5102](https://github.com/kubb-labs/kubb/pull/5102))
- An import that a printer handler takes from `ctx.from()` gets a relative path in the generated file. Before, it was the absolute path on your machine. ([#5108](https://github.com/kubb-labs/kubb/pull/5108))
- `ctx.from(plugin)` points at the right schema when a macro gives one schema the name of another. ([#5103](https://github.com/kubb-labs/kubb/pull/5103))

### @kubb/ast

#### Features

- Add `ast.ref.getTarget(node)`, which returns the schema a ref points at. Reading `schema` from a ref node is deprecated and works until v6. See [Deprecations](/docs/5.x/reference/deprecations#kubb-ast). ([#5097](https://github.com/kubb-labs/kubb/pull/5097))
- `GenericOperationNode`, and `createOperation` without `method` and `path`, are deprecated and work until v6. ([#5089](https://github.com/kubb-labs/kubb/pull/5089))

### @kubb/cli

#### Bug Fixes

- `kubb validate` warns when it finds a config that does not load. It then validates with `@kubb/adapter-oas`, without the config's adapter and `security` limits. ([#5078](https://github.com/kubb-labs/kubb/pull/5078))

### @kubb/adapter-oas

#### Bug Fixes

- A schema with `oneOf` or `anyOf` next to `allOf` keeps its union, so `allOf: [Pet], oneOf: [Cat, Dog]` gives `Pet & (Cat | Dog)`. Before, it gave `Pet`. Generated types can get stricter. ([#5087](https://github.com/kubb-labs/kubb/pull/5087))
- A union keeps its discriminator values when two of its `oneOf` alternatives share a nested schema. ([#5095](https://github.com/kubb-labs/kubb/pull/5095))
- A component with a numeric name, such as `404`, comes after the schemas it refers to. ([#5082](https://github.com/kubb-labs/kubb/pull/5082))
- A warning on a tuple item points at its `prefixItems` entry, so the CLI shows its line in the spec. Before, it pointed at `items` and showed no line. ([#5074](https://github.com/kubb-labs/kubb/pull/5074))
- `adapterOas({ validate: true })` finishes its check of the spec before the plugins run. A large spec takes about half a second longer. ([#5104](https://github.com/kubb-labs/kubb/pull/5104))

### @kubb/schema-json

#### Features

- Add `@kubb/schema-json`, an experimental package that converts JSON Schema into Kubb schema nodes. ([#5088](https://github.com/kubb-labs/kubb/pull/5088))

### kubb

#### Breaking Changes

- `@kubb/parser-md` is removed, and `defineConfig` no longer adds `parserMd()`. Remove it and its import from a config that lists it. Kubb still writes a `.md` file, as its sources joined by a blank line. ([#5083](https://github.com/kubb-labs/kubb/pull/5083))
- The Markdown components `Callout`, `Frontmatter`, `Heading`, `List` and `Paragraph` are removed from `kubb/jsx`. Write Markdown as text in `<Raw>`. ([#5083](https://github.com/kubb-labs/kubb/pull/5083))

## v5.44.0 — Dec 26, 2026

### @kubb/core

#### Bug Fixes

- `kubb-lock.json` no longer changes when an unrelated dependency is updated. Its hash covers only Kubb, its plugins and adapters, and the tools set in `output.format` and `output.lint`. The first run after this update writes a new hash once. ([#5064](https://github.com/kubb-labs/kubb/pull/5064))

### @kubb/cli

#### Features

- Add `kubb telemetry status`, `enable`, and `disable` to turn telemetry on or off for a machine. See [`kubb telemetry`](/docs/5.x/reference/commands/telemetry). ([#5066](https://github.com/kubb-labs/kubb/pull/5066))
- `KUBB_TELEMETRY_DEBUG=1` prints the telemetry payload and sends nothing. ([#5066](https://github.com/kubb-labs/kubb/pull/5066))
- The telemetry notice prints once per machine instead of on every run. ([#5066](https://github.com/kubb-labs/kubb/pull/5066))
- Telemetry sends the CI provider, package manager, CPU architecture, the number of operations and schemas, and one `kubb.step` event per format, lint, or `postGenerate` command. ([#5066](https://github.com/kubb-labs/kubb/pull/5066))
- Telemetry attributes follow the OpenTelemetry names, such as `process.runtime.name` and `os.type`. `kubb.errors` is now `kubb.error_codes`, `kubb.files_created` is `kubb.file_count`, `kubb.plugins` is one comma-joined string, and a failed run has `kubb.status: "failure"`. `kubb.version`, `kubb.node_version`, and `kubb.plugin.<name>` are removed. See [What is collected](/docs/5.x/reference/telemetry#what-is-collected). ([#5066](https://github.com/kubb-labs/kubb/pull/5066))
- Telemetry sends anonymous failure details: where a diagnostic points and the error's class and Node.js code. A failed `kubb validate`, `kubb studio`, or config load sends its diagnostic. See [Telemetry](/docs/5.x/reference/telemetry). ([#5065](https://github.com/kubb-labs/kubb/pull/5065))

### @kubb/adapter-oas

#### Features

- `KUBB_INPUT_NOT_FOUND` prints the file system error as `caused by`, such as `ENOENT`. ([#5065](https://github.com/kubb-labs/kubb/pull/5065))

## v5.43.0 — Dec 23, 2026

### @kubb/core

#### Features

- `output.format` and `output.lint` accept `'bun'`, which runs `bun fmt` (Bun 1.4.4 or later) and `bun lint --fix` (Bun 1.5 or later) over the generated files. `'auto'` never picks it. ([#5057](https://github.com/kubb-labs/kubb/pull/5057))
- A custom adapter can return `macros` next to `parse`, and Kubb runs them before any plugin reads the schemas and operations. ([#5051](https://github.com/kubb-labs/kubb/pull/5051))

#### Bug Fixes

- `output.clean` keeps the files in `shared.path` when one of the specs that share it fails to parse. ([#5052](https://github.com/kubb-labs/kubb/pull/5052))

### @kubb/adapter-oas

#### Features

- `adapterOas()` takes a `macros` option, so one macro rewrites the schemas and operations every plugin reads. Each plugin's own macros run after these. ([#5051](https://github.com/kubb-labs/kubb/pull/5051))

#### Bug Fixes

- `openapi-types` is updated to 13, so the exported OpenAPI types accept boolean schemas. A numeric server variable value, such as `default: 8443`, reaches plugins as a string. ([#5048](https://github.com/kubb-labs/kubb/pull/5048))

### unplugin-kubb

#### Bug Fixes

- Rollup 5 is supported. The `rollup` peer range is `^3 || ^4 || ^5`. ([#5046](https://github.com/kubb-labs/kubb/pull/5046))

## v5.42.0 — Dec 18, 2026

### @kubb/cli

#### Features

- `kubb generate` and Kubb Studio show a run the same way, as steps of one timeline. The live plugin table and file progress bar are gone. ([#5041](https://github.com/kubb-labs/kubb/pull/5041))

#### Breaking Changes

- The deprecated `kubb:hooks:*` and `kubb:hook:*` events are removed. Listen to `kubb:commands:*` and `kubb:command:*`, which carry the same payloads. ([#5041](https://github.com/kubb-labs/kubb/pull/5041))

### @kubb/studio

#### Breaking Changes

- Run events use 10 names in place of one per hook: `kubb:start`, `kubb:step:*`, `kubb:action:*`, `kubb:message`, `kubb:diagnostic`, and `kubb:result`. Names such as `kubb:generation:start` are gone, `data` is one object, and the `GenerationEvent*` exports are now `KubbEvent*`. ([#5042](https://github.com/kubb-labs/kubb/pull/5042))

### @kubb/build

#### Features

- Builds ship type declarations (`.d.mts` and `.d.cts`) next to the `dist` files, so a package that imports a build gets its types. ([#5036](https://github.com/kubb-labs/kubb/pull/5036))

## v5.41.7 — Dec 15, 2026

### @kubb/cli

#### Bug Fixes

- `kubb search` and `kubb list` are removed. Find extensions on the [registry](https://kubb.dev/extensions), and run `kubb update` to see and apply updates. ([#5030](https://github.com/kubb-labs/kubb/pull/5030))
- `kubb studio list` and the other CLI tables line up when a cell is colored. ([#5031](https://github.com/kubb-labs/kubb/pull/5031))

## v5.41.6 — Dec 14, 2026

### @kubb/cli

#### Bug Fixes

- Reporters are removed. Kubb prints a rich view in a terminal and plain text in CI and for AI agents. `kubb generate` and `kubb validate` drop `--reporter`, the JSON report, the HTML report, and the `.kubb` log file. To upgrade, drop `reporters` from your config and `--reporter` from your scripts. ([#5011](https://github.com/kubb-labs/kubb/pull/5011), [#5012](https://github.com/kubb-labs/kubb/pull/5012))
- `kubb self-update` is removed. Update the `kubb` package with your own package manager, then run `kubb update`. ([#5009](https://github.com/kubb-labs/kubb/pull/5009))
- `kubb add` adds only the ids you pass, and warns about a required plugin the config lacks instead of adding it. Run `kubb add plugin-ts plugin-zod` to add both. ([#5010](https://github.com/kubb-labs/kubb/pull/5010))
- `kubb remove` refuses only a plugin that another plugin lists in `dependencies`, not the only provider of a capability. ([#5010](https://github.com/kubb-labs/kubb/pull/5010))
- `kubb studio` drops the deprecated `--allow-install`, `--allow-save-input`, and `--allow-read-ast` flags. Use `--allow-add`, `--allow-input-edit`, and `--allow-read-input`. ([#5010](https://github.com/kubb-labs/kubb/pull/5010))
- `kubb update` no longer offers to regenerate after the install. Run `kubb generate` afterward. ([#5010](https://github.com/kubb-labs/kubb/pull/5010))
- `kubb generate --watch` prints the time of each rebuild, and Ctrl+C stops watching instead of the `r` and `q` keys. ([#5010](https://github.com/kubb-labs/kubb/pull/5010))
- The help for an expired Kubb Studio pairing code names `kubb_start_runner` as the MCP tool that gives a new code. ([#5013](https://github.com/kubb-labs/kubb/pull/5013))

### @kubb/core

#### Bug Fixes

- `createReporter`, `cliReporter`, `jsonReporter`, and the `Reporter` types are removed. `printSummary` prints one config's summary. ([#5011](https://github.com/kubb-labs/kubb/pull/5011), [#5012](https://github.com/kubb-labs/kubb/pull/5012))

### @kubb/adapter-oas

#### Bug Fixes

- A `oneOf` or `anyOf` of `const` and `title` members reads as a named enum in OpenAPI 3.2 documents too. ([#5007](https://github.com/kubb-labs/kubb/pull/5007))
- `@readme/openapi-parser` is updated to 12, and other runtime dependencies to their latest minor and patch versions, across all packages. ([#5014](https://github.com/kubb-labs/kubb/pull/5014))

### @kubb/ast

#### Bug Fixes

- The unused `ast.json` namespace and its `@kubb/ast/json` export are removed. ([#5007](https://github.com/kubb-labs/kubb/pull/5007))

## v5.41.5 — Dec 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- In OpenAPI 3.1, a base schema with a `discriminator` mapping types its discriminator property as the mapped values plus its own schema name, such as `'circle' | 'Base'`, so the base stays valid on its own. Children that extend it through `allOf` stay narrowed to their own values. Swagger 2.0 and OpenAPI 3.0 output does not change. ([#5000](https://github.com/kubb-labs/kubb/pull/5000))
- Kubb reports the `KUBB_INFERRED_TYPE` warning, with the schema name, when a schema has no `type` and Kubb infers a string or number from keywords such as `minLength`, `pattern`, or `minimum`. Add `type` to the schema to silence it. ([#5000](https://github.com/kubb-labs/kubb/pull/5000))
- For Swagger 2.0 and OpenAPI 3.0 documents, the loader removes a boolean `exclusiveMinimum` or `exclusiveMaximum` and adds `null` to the `enum` of a nullable schema. Output only changes for an empty `enum` on a nullable schema, which now holds `null`. ([#5001](https://github.com/kubb-labs/kubb/pull/5001))

## v5.41.4 — Dec 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- `format`, length, range, and item-count keywords next to a `$ref`, or next to a one-member `allOf` around one, merge into a plain string, number, or array target, so plugins such as `@kubb/plugin-zod` print them instead of dropping them. In Swagger 2.0 and OpenAPI 3.0 documents, keywords next to a bare `$ref` stay ignored. ([#4999](https://github.com/kubb-labs/kubb/pull/4999))
- Fix `Maximum call stack size exceeded` in 5.41.3 for a discriminated union whose member includes the same union, such as an `And` filter whose `matches` lists every filter. ([#4997](https://github.com/kubb-labs/kubb/pull/4997))

## v5.41.3 — Dec 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- In `preserve` mode, a union member whose discriminator is optional now makes it required with the member's own enum, such as `Sedan & { type: SedanTypeEnum }` for `enums: 'root'`. Since 5.41.0, every member shared one `TypeEnum` that held only the first member's value, and with plugin-ts `enum: { type: 'enum' }` the copy was `never`. A member that already requires the discriminator, for example through a base schema, prints as itself, so `Car` is `Sedan | SUV`. ([#4994](https://github.com/kubb-labs/kubb/pull/4994))
- With `enums: 'root'`, an enum declared next to `allOf`, such as `type: { enum: [SUV] }` on a schema that extends `Vehicle`, is named after its schema (`SUVTypeEnum`). Before, every such schema shared one `TypeEnum` that held only the first value, so `SUV` accepted only `'Sedan'`. ([#4994](https://github.com/kubb-labs/kubb/pull/4994))
- A `propertyNames` schema without a `type` parses as a string key, so plugin-zod prints `z.record(z.string(), …)` instead of `z.record(z.unknown(), …)`, which fails Zod 4 type checking. ([#4994](https://github.com/kubb-labs/kubb/pull/4994))

## v5.41.2 — Dec 10, 2026

### @kubb/adapter-oas

#### Bug Fixes

- With `discriminator: 'propagate'`, a discriminator child that is only a single-member `allOf`, such as `allOf: [{ $ref: Target }]`, now gets its discriminant. plugin-ts prints it as `Target & { type: 'two' }` instead of a plain `Target` alias. ([#4992](https://github.com/kubb-labs/kubb/pull/4992))

## v5.41.1 — Dec 10, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Errors about a URL `input` leave out its query string and fragment, so the signature of a presigned URL stays out of logs. Kubb still fetches the full URL. ([#4988](https://github.com/kubb-labs/kubb/pull/4988))
- Running `kubb` locally with a Kubb Studio S3 `input` (`s3+<bucket id>/<key>`) fails with a clear error. That input only works in runs Studio starts. ([#4990](https://github.com/kubb-labs/kubb/pull/4990))

## v5.41.0 — Dec 10, 2026

### @kubb/core

#### Features

- `kubb-extension.json` takes `provides` and `requires`. An extension lists the capabilities it gives other extensions in `provides`, such as `[{ "name": "types" }]`, with an optional `when` for the options they depend on. An extension that needs a capability from any provider lists it in `requires`. ([#4971](https://github.com/kubb-labs/kubb/pull/4971))

#### Bug Fixes

- Durations in the CLI output, the reporters, and the HTML report read in the largest fitting unit, such as `1.5s` or `2m 34s`. ([#4978](https://github.com/kubb-labs/kubb/pull/4978))
- The `KUBB_RENDER_FAILED` help says to set `jsxImportSource` to `kubb/jsx`, or to `@kubb/renderer-jsx` without the `kubb` package. ([#4983](https://github.com/kubb-labs/kubb/pull/4983))

### @kubb/cli

#### Features

- `kubb init`, `kubb add`, and `kubb remove` read `requires` and `provides`. `kubb init` reports a required capability that no chosen plugin provides, `kubb add` offers a plugin that provides it, and `kubb remove` refuses to remove the only plugin that provides a capability another plugin requires. ([#4972](https://github.com/kubb-labs/kubb/pull/4972))
- `kubb studio build` prints two install commands: `Use` for the build's version and `Latest` for the latest release. The `--json` output adds `versionUrl`. ([#4979](https://github.com/kubb-labs/kubb/pull/4979))

### @kubb/adapter-oas

#### Bug Fixes

- In `preserve` mode, a union member whose schema already pins the discriminator to its mapped values is no longer intersected with the same literal, so `Pet` prints as `Cat | Dog`. With plugin-ts `enum: { type: 'enum' }`, that intersection was `never`. ([#4985](https://github.com/kubb-labs/kubb/pull/4985))

### @kubb/ast

#### Features

- An enum node can name the enum its values belong to through `memberOf`, and `macroDiscriminatorEnum` in `@kubb/kit` takes a `memberOf` option. A printer can use it to print a discriminant as `PetType.cat`. ([#4985](https://github.com/kubb-labs/kubb/pull/4985))

## v5.40.1 — Dec 9, 2026

### @kubb/sandbox

#### Bug Fixes

- A second `kubb add` in the browser sandbox no longer fails with `npm error code E503`. The runner serves the npm registry on guest port 7002 and forwards each request without its headers. ([#4969](https://github.com/kubb-labs/kubb/pull/4969))

## v5.40.0 — Dec 9, 2026

### @kubb/cli

#### Features

- `kubb studio build` loads `@kubb/build` from `KUBB_BUILD_PATH` when the project has none installed. The Kubb GitHub Action uses it, so a project no longer needs `@kubb/build` as a devDependency for CI builds. ([#4966](https://github.com/kubb-labs/kubb/pull/4966))

## v5.39.1 — Dec 9, 2026

### @kubb/studio

#### Bug Fixes

- A Studio build run resolves a config's relative `root` from the runner's project folder, so the Docker runner finds `input` again. ([#4964](https://github.com/kubb-labs/kubb/pull/4964))

## v5.39.0 — Dec 9, 2026

### @kubb/sandbox

#### Features

- New package that runs Kubb's browser sandbox in a browser tab with the Kubb runner started. `saveExtension()` keeps an added extension on the device, so the next start restores it in about a second. ([#4960](https://github.com/kubb-labs/kubb/pull/4960))

## v5.38.0 — Dec 9, 2026

### @kubb/build

#### Features

- New package that creates Kubb Studio builds. `createBuild(options)` returns a build with `generate()`, `pack()`, and `publish()`. It brings its own tsdown, so a project no longer needs tsdown to publish a build. ([#4955](https://github.com/kubb-labs/kubb/pull/4955))

### @kubb/cli

#### Breaking Changes

- Kubb Studio calls snapshots builds now. `kubb studio snapshot` is now `kubb studio build`, and the `--json` output names the package URL `buildIdUrl`. ([#4952](https://github.com/kubb-labs/kubb/pull/4952))
- `kubb studio build` needs `@kubb/build` installed at the same version as `kubb`: `npm i -D @kubb/build`. ([#4955](https://github.com/kubb-labs/kubb/pull/4955))
- `--name` is removed. Studio names the package after the project, and a CI token in `KUBB_TOKEN` must belong to a project. ([#4957](https://github.com/kubb-labs/kubb/pull/4957))

#### Features

- `kubb studio build` also runs outside CI and takes `--bump patch|minor|major`. ([#4957](https://github.com/kubb-labs/kubb/pull/4957))
- Kubb Studio can ask a connected runner to build a package. The runner needs `--allow-write` and `@kubb/build` in the project. ([#4957](https://github.com/kubb-labs/kubb/pull/4957))

### @kubb/studio

#### Breaking Changes

- `createSnapshot` and `createSnapshotPackage` are removed. Use `createBuild` from `@kubb/build`. The `Snapshot*` protocol types are now `Build*`, and `KUBB_SNAPSHOT_FAILED` is now `KUBB_STUDIO_BUILD_FAILED`. ([#4952](https://github.com/kubb-labs/kubb/pull/4952), [#4955](https://github.com/kubb-labs/kubb/pull/4955))

## v5.37.0 — Dec 8, 2026

### @kubb/cli

#### Breaking Changes

- `kubb generate` drops `--diff`. Run `kubb generate` and then `git diff` to see the changed lines. ([#4948](https://github.com/kubb-labs/kubb/pull/4948))
- The `json` report names line counts `additions` and `deletions` instead of `linesAdded` and `linesRemoved`. ([#4948](https://github.com/kubb-labs/kubb/pull/4948))

### @kubb/core

#### Breaking Changes

- `ChangedFile` is now `FileChange`, and its status union is exported as `FileStatus`. ([#4948](https://github.com/kubb-labs/kubb/pull/4948))

#### Features

- Export `formatFileRow`, which prints one changed file the way the plain summary does. ([#4948](https://github.com/kubb-labs/kubb/pull/4948))

### @kubb/studio

#### Breaking Changes

- A dry run's `changes` use `FileChange`, and the snapshot lists `changed` and `removed` are now `modified` and `deleted`. Update Kubb Studio together with this release. ([#4948](https://github.com/kubb-labs/kubb/pull/4948))

## v5.36.2 — Dec 8, 2026

### @kubb/studio

#### Bug Fixes

- `readDocument` refuses a document over 24 MB instead of breaking the runner's connection. ([#4946](https://github.com/kubb-labs/kubb/pull/4946))

## v5.36.1 — Dec 8, 2026

### @kubb/studio

#### Bug Fixes

- The runner gains `readDocument`, which returns the OpenAPI document a run generated from, so Kubb Studio can render it as API docs. It needs `--allow-read-input`. ([#4944](https://github.com/kubb-labs/kubb/pull/4944))

## v5.36.0 — Dec 8, 2026

### @kubb/cli

#### Features

- `kubb studio push [spec] --runner <runner>` sends an OpenAPI document to a connected runner, which saves it as its input and generates. ([#4940](https://github.com/kubb-labs/kubb/pull/4940))
- `--allow-install`, `--allow-save-input`, and `--allow-read-ast` are now `--allow-add`, `--allow-input-edit`, and `--allow-read-input`. The old flags still work with a deprecation warning. ([#4943](https://github.com/kubb-labs/kubb/pull/4943))

### @kubb/studio

#### Breaking Changes

- The protocol permission keys follow the new flag names: `allowAdd`, `allowInputEdit`, and `allowReadInput`. Update the runner and Kubb Studio together. ([#4943](https://github.com/kubb-labs/kubb/pull/4943))

## v5.35.0 — Dec 8, 2026

### @kubb/cli

#### Features

- `kubb studio list` replaces `kubb studio status` and shows every project on this machine paired with Kubb Studio. ([#4930](https://github.com/kubb-labs/kubb/pull/4930))

## v5.34.2 — Dec 7, 2026

### @kubb/cli

#### Bug Fixes

- `kubb add` and `kubb remove` group extensions under `Official` and `Community` titles. ([#4927](https://github.com/kubb-labs/kubb/pull/4927))

## v5.34.1 — Dec 7, 2026

### @kubb/cli

#### Features

- `kubb self-update` updates the Kubb CLI with the package manager that installed it. Other commands print a notice when a newer version is on npm. ([#4924](https://github.com/kubb-labs/kubb/pull/4924))

## v5.34.0 — Dec 7, 2026

### @kubb/cli

#### Breaking Changes

- `kubb studio login` and `kubb studio logout` are now `kubb studio pair` and `kubb studio unpair`. ([#4912](https://github.com/kubb-labs/kubb/pull/4912))
- `kubb studio connect` is replaced by `kubb studio run`, which runs in the terminal, and `kubb studio start`, which runs in the background and prints the runner ID. `kubb studio` alone runs `run`. ([#4912](https://github.com/kubb-labs/kubb/pull/4912))
- The camelCase flags are removed. Use the kebab-case spelling, such as `--allow-write` and `--log-level`, and `kubb update --dry-run` instead of `--check`. ([#4921](https://github.com/kubb-labs/kubb/pull/4921))
- `kubb studio snapshot` no longer takes `--token`. Set the CI API key in `KUBB_TOKEN`. ([#4921](https://github.com/kubb-labs/kubb/pull/4921))

#### Features

- `kubb search <query>` finds plugins, adapters, and parsers in the Kubb registry, such as `kubb search zod`. ([#4912](https://github.com/kubb-labs/kubb/pull/4912))

### @kubb/studio

#### Breaking Changes

- Kubb Studio calls an agent a runner. Every `Agent*` export is now `Runner*`, such as `connectRunner` and `RunnerMessage`, and `KUBB_AGENT_MAX_GENERATIONS` is now `KUBB_RUNNER_MAX_GENERATIONS`. To upgrade, rename the environment variables and run `kubb studio pair` again in each project. ([#4918](https://github.com/kubb-labs/kubb/pull/4918))
- The client pairs, connects, and renews tokens only on Kubb Studio's current `/api/device` and `/api/me/socket` routes. `AGENT_SOCKET_PATH` is now `SOCKET_PATH`. ([#4913](https://github.com/kubb-labs/kubb/pull/4913), [#4917](https://github.com/kubb-labs/kubb/pull/4917))

#### Features

- Kubb Studio can stop a runner. The runner exits and keeps its pairing. ([#4912](https://github.com/kubb-labs/kubb/pull/4912))

### unplugin-kubb

#### Bug Fixes

- Importing a config's `input` file loads it as a spec when the project path goes through a symlink, such as `/var` on macOS. ([#4916](https://github.com/kubb-labs/kubb/pull/4916))

## v5.33.1 — Dec 5, 2026

### @kubb/cli

#### Bug Fixes

- `kubb add` and `kubb remove` take several ids. Without ids, they open a searchable list to pick several extensions. ([#4909](https://github.com/kubb-labs/kubb/pull/4909))

## v5.33.0 — Dec 5, 2026

### @kubb/cli

#### Features

- `kubb add`, `kubb init`, and `kubb update` install the libraries a plugin's generated code imports, such as `zod`. A plugin lists them in `runtimeDependencies` in its `kubb-extension.json`. ([#4902](https://github.com/kubb-labs/kubb/pull/4902))

#### Bug Fixes

- `kubb generate` and `kubb validate` print a plain summary in CI, a pipe, or an AI agent, without the banner or spinners. ([#4904](https://github.com/kubb-labs/kubb/pull/4904))
- A wrong flag, argument, or environment variable exits with code 2, so `kubb generate --check` keeps 1 for out-of-date files. `kubb studio` exits with 130 on Ctrl+C and 143 on `SIGTERM`. ([#4905](https://github.com/kubb-labs/kubb/pull/4905))

### @kubb/core

#### Bug Fixes

- Generation is faster on large specs. The output does not change. ([#4903](https://github.com/kubb-labs/kubb/pull/4903))

## v5.32.0 — Dec 5, 2026

### @kubb/adapter-oas

#### Bug Fixes

- `kubb validate` prints the line and column of each `KUBB_INVALID_SPEC` problem, such as `at: openapi.yaml:8:9`, and names it by its JSON pointer. The `json` report has a `position`, and `kubb generate` with `validate: true` adds the location to each warning. ([#4896](https://github.com/kubb-labs/kubb/pull/4896))

### @kubb/cli

#### Features

- When an AI coding agent, such as Claude Code, Cursor, or Codex, runs `kubb generate` or `kubb validate`, Kubb prints plain text: a headline, the changed files, a `versions:` line, and up to 20 problems with their line, cause, fix, and docs link. Pass `--reporter json` for the JSON report, which now lists changed files in `files` and has a `versions` object. ([#4895](https://github.com/kubb-labs/kubb/pull/4895))
- The `kubb mcp` command, the `@kubb/mcp` package, and the Kubb Claude Code plugin are removed. An agent with a shell runs the `kubb` CLI directly, and a client without one uses the [Kubb Studio connector](/docs/5.x/ai/studio). To migrate, run `/plugin uninstall kubb`, remove the `kubb` entry from your MCP client config, and uninstall `@kubb/mcp`. ([#4895](https://github.com/kubb-labs/kubb/pull/4895))

#### Bug Fixes

- The telemetry notice no longer prints when an AI coding agent runs a command. `KUBB_DISABLE_TELEMETRY=1` still turns telemetry off. ([#4896](https://github.com/kubb-labs/kubb/pull/4896))
- A command error prints once. An unknown flag, such as `kubb generate --nope`, no longer prints an `AggregateError` stack trace. ([#4896](https://github.com/kubb-labs/kubb/pull/4896))
- The problems of a config that throws before its summary are printed instead of dropped. ([#4898](https://github.com/kubb-labs/kubb/pull/4898))

### @kubb/core

#### Bug Fixes

- `fsStorage().readKeys()` lists hidden files, such as those in `src/gen/.kubb`, and `output.clean` deletes them. Kubb Studio no longer reports the `.kubb` files as changed on every run. ([#4893](https://github.com/kubb-labs/kubb/pull/4893))

### @kubb/kit

#### Bug Fixes

- Installing a plugin next to `kubb` no longer warns about an unmet peer dependency on `@kubb/ast` or `@kubb/core`. ([#4890](https://github.com/kubb-labs/kubb/pull/4890))
- A sticky `RegExp` in `include`, `exclude`, or `override`, such as `/pets/y`, matches on every call, not only the first. ([#4867](https://github.com/kubb-labs/kubb/pull/4867))

### @kubb/studio

#### Features

- The `kubb:diagnostic` event has a `position` with the spec file, line, and column when the spec is a local file in the project. ([#4895](https://github.com/kubb-labs/kubb/pull/4895))

#### Bug Fixes

- Kubb Studio can set an adapter option, such as `integerType`, in a `kubb.config.ts` that sets no `adapter`. ([#4897](https://github.com/kubb-labs/kubb/pull/4897))

### kubb

#### Bug Fixes

- `npm i kubb` and `npx kubb init` work again on npm 10, which failed with "Cannot read properties of null (reading 'edgesOut')". ([#4897](https://github.com/kubb-labs/kubb/pull/4897))

## v5.31.0 — Dec 4, 2026

### @kubb/studio

#### Features

- `GenerateInput.dryRun` generates into memory and writes no file. The result lists each file the run would add, modify, or delete in `changes`, with `linesAdded` and `linesRemoved`. A dry run needs `--allow-read` and runs no formatter, linter, or `output.postGenerate`. ([#4886](https://github.com/kubb-labs/kubb/pull/4886))
- `GenerateResult.versions` holds the Kubb release of the agent and the version of each installed Kubb extension, such as `@kubb/plugin-ts`. ([#4886](https://github.com/kubb-labs/kubb/pull/4886))
- An operation in the code index holds its OpenAPI `tags`. ([#4886](https://github.com/kubb-labs/kubb/pull/4886))

An agent from before this release ignores `dryRun` and writes the files, so Kubb Studio sends a dry run only to an agent on 5.31.0 or later.

## v5.30.1 — Dec 3, 2026

### @kubb/studio

#### Bug Fixes

- Breaking for the Studio connection: a command, event, or result names another resource as an object. Upgrade Kubb Studio and its agents together. ([#4882](https://github.com/kubb-labs/kubb/pull/4882))
  - A run is `run.id` in `GenerateInput`, `ReadFilesInput`, `ReadInputInput`, `GenerationEvent`, and `DiskOutput`, where it was `runId`.
  - `AgentConnectInfo` has `agent.slug` and `organization.slug`, where it had `agentSlug` and `organizationSlug`. The `studio:connected` hook gets the new names.
  - `PairingResult` has `organization.slug` next to `agent`, where it had `agent.organizationSlug`.
  - `AgentMessage.STUDIO_OUTDATED` is removed. A request without `run.id` is refused with `AgentMessage.RUN_REQUIRED`.

## v5.30.0 — Dec 3, 2026

### @kubb/adapter-oas

#### Bug Fixes

- `not`, `contains`, and `if`/`then`/`else` checks keep working with `emptySchemaType: 'void'` or `unknownType: 'void'`. A subschema without a type inside them reads as `unknown`. ([#4878](https://github.com/kubb-labs/kubb/pull/4878))
- `if`/`then`/`else`, `dependentRequired`, and `dependentSchemas` of an inline `allOf` member stay in the schema a `$ref` resolves to. ([#4879](https://github.com/kubb-labs/kubb/pull/4879))

### @kubb/cli

#### Features

- `kubb studio snapshot` sends the repository and pull request of a GitHub Actions run, and waits until Kubb Studio has stored the snapshot. ([#4873](https://github.com/kubb-labs/kubb/pull/4873))

### @kubb/studio

#### Features

- Breaking for the Studio connection: `jobId` is now `runId`, and `AgentMessage.JOB_REQUIRED` is now `AgentMessage.RUN_REQUIRED`. Upgrade Kubb Studio and its agents together. ([#4876](https://github.com/kubb-labs/kubb/pull/4876))

### unplugin-kubb

#### Bug Fixes

- An `enum` declared inside a function compiles to an object instead of being dropped. ([#4880](https://github.com/kubb-labs/kubb/pull/4880))

## v5.29.5 — Dec 3, 2026

### @kubb/adapter-oas

#### Bug Fixes

- With `discriminator: 'propagate'`, a discriminator on a property or on array `items` gives each `$ref` member its required discriminant, such as `type: 'one'`. ([#4872](https://github.com/kubb-labs/kubb/pull/4872))

### @kubb/parser-ts

#### Bug Fixes

- Inlining is faster on large specs, because a function body parses once instead of five times. The generated output stays the same. ([#4870](https://github.com/kubb-labs/kubb/pull/4870))

## v5.29.4 — Dec 2, 2026

### @kubb/adapter-oas

#### Bug Fixes

- A `prefixItems` tuple is closed when `maxItems` is no larger than its length, so `@kubb/plugin-zod` and `@kubb/plugin-valibot` print it without a rest element. ([#4865](https://github.com/kubb-labs/kubb/pull/4865))

  ```diff
  - export const coordinateSchema = z.tuple([z.number(), z.number()], z.unknown())
  + export const coordinateSchema = z.tuple([z.number(), z.number()])
  ```

### @kubb/studio

#### Bug Fixes

- Remove the `sandbox` and `global` agent kinds. Kubb Studio runs its free sandbox in the browser, and a hosted agent is always `managed`. ([#4862](https://github.com/kubb-labs/kubb/pull/4862))
- Add `serveAgent` and `lineTransport`, which serve the agent's commands to one local peer over a socket or stdin and stdout. ([#4862](https://github.com/kubb-labs/kubb/pull/4862))

## v5.29.3 — Dec 1, 2026

### @kubb/adapter-oas

#### Bug Fixes

- `adapterOas` checks the spec only with `validate: true`, so `kubb generate` is about 0.5 s faster on a large spec. Output and exit codes stay the same. Run `kubb validate` to check a spec on its own. ([#4856](https://github.com/kubb-labs/kubb/pull/4856))

  ```diff
  - adapter: adapterOas(),
  + adapter: adapterOas({ validate: true }),
  ```

### @kubb/cli

#### Bug Fixes

- `kubb generate` starts about 12 ms sooner on macOS. Only `generate --watch`, `studio`, and `mcp` set the process title, and the `--check` code loads only with `--check` or `--diff`. ([#4860](https://github.com/kubb-labs/kubb/pull/4860))

## v5.29.2 — Nov 30, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Bundle external `$ref`s with `api-ref-bundler` 1.0.0, which fixes a prototype pollution bypass (CWE-1321). ([#4849](https://github.com/kubb-labs/kubb/pull/4849))

### @kubb/cli

#### Bug Fixes

- `kubb generate --check` on Windows no longer reports the root barrel as deleted when `output.clean` is on. ([#4852](https://github.com/kubb-labs/kubb/pull/4852))

## v5.29.1 — Nov 30, 2026

### @kubb/cli

#### Bug Fixes

- `kubb_generate` and `kubb studio snapshot` print the same change summary as `kubb generate`, such as `3 modified · +11 −7`. ([#4846](https://github.com/kubb-labs/kubb/pull/4846))

## v5.29.0 — Nov 29, 2026

### @kubb/adapter-oas

#### Features

- `kubb validate` checks OpenAPI 3.2 documents. ([#4833](https://github.com/kubb-labs/kubb/pull/4833))
- Inherited and referenced `readOnly` properties stay out of request types, and `writeOnly` properties stay out of response types. ([#4833](https://github.com/kubb-labs/kubb/pull/4833))

#### Bug Fixes

- A schema whose name is already taken gets the next free suffix, such as `PetSchema2`, instead of being lost. ([#4833](https://github.com/kubb-labs/kubb/pull/4833))
- A plain schema name in a discriminator `mapping` narrows the union like a `$ref` does. ([#4833](https://github.com/kubb-labs/kubb/pull/4833))
- A `$ref` to a `false` schema generates `never`, and a property named `__proto__` survives an `allOf` merge. ([#4833](https://github.com/kubb-labs/kubb/pull/4833))
- A spec `format` such as `constructor` or `toString` is reported as unsupported. ([#4832](https://github.com/kubb-labs/kubb/pull/4832))

### @kubb/cli

#### Features

- `kubb studio` remembers a project by its config folder, so running it from a subfolder reuses the pairing. A project paired from a subfolder with an older CLI pairs again once. ([#4834](https://github.com/kubb-labs/kubb/pull/4834))
- Set `KUBB_STUDIO_CONTROL_PORT` to choose the port of the `kubb studio start` worker. ([#4834](https://github.com/kubb-labs/kubb/pull/4834))
- Remove `--allow-file-refs` from `kubb studio`. Use the new `security` option in `kubb.config.ts` instead. ([#4842](https://github.com/kubb-labs/kubb/pull/4842))

  ```diff
  - npx kubb studio connect --allow-file-refs
  + // kubb.config.ts
  + security: { read: { allow: ['../shared-schemas'] } }
  ```

#### Bug Fixes

- `--token` on `kubb studio snapshot` is deprecated. Set `KUBB_TOKEN` instead, so the key stays out of your shell history. ([#4831](https://github.com/kubb-labs/kubb/pull/4831))
- Ctrl+C stops `kubb generate --watch` even while a spinner runs, and the command exits with 130 or 143 instead of 0. A failed `kubb generate`, `kubb validate`, or `kubb init` keeps its exit code. ([#4834](https://github.com/kubb-labs/kubb/pull/4834))

### @kubb/core

#### Features

- Add a `security` option to `kubb.config.ts` that sets which local files and hosts Kubb may read. Secret files such as `.env`, private keys, and `credentials.json` are always refused with `KUBB_ACCESS_REFUSED`. `kubb generate`, `kubb validate`, Kubb Studio agents, and the MCP server all follow these rules. ([#4842](https://github.com/kubb-labs/kubb/pull/4842))

  ```ts
  export default defineConfig({
    security: {
      net: { allow: ['specs.corp.internal'] },
    },
  })
  ```

- A missing config, a missing `output.path`, or an unknown `output.format` or `output.lint` tool fails with `KUBB_INVALID_CONFIG`. An invalid `include`, `exclude`, or `override` filter fails with `KUBB_INVALID_PLUGIN_OPTIONS`. ([#4832](https://github.com/kubb-labs/kubb/pull/4832))
- A plugin that throws fails only itself, with `KUBB_PLUGIN_FAILED`, and the other plugins still run. ([#4834](https://github.com/kubb-labs/kubb/pull/4834))
- For plugin authors: `driver.inputNode` is deprecated in favor of `driver.input`, and `runHook` in favor of `runCommand`. Both old names are removed in v6. ([#4833](https://github.com/kubb-labs/kubb/pull/4833), [#4837](https://github.com/kubb-labs/kubb/pull/4837))

#### Bug Fixes

- `output.postGenerate` keeps a quoted argument, such as `--flag="a b"`, as one argument. ([#4834](https://github.com/kubb-labs/kubb/pull/4834))
- The `kubb-lock.json` hash ignores a `package.json` above the workspace root. A project with such a file gets a new hash on its next run. ([#4835](https://github.com/kubb-labs/kubb/pull/4835))
- Large specs with long chains of references generate faster and no longer overflow the stack. ([#4835](https://github.com/kubb-labs/kubb/pull/4835))

### @kubb/kit

#### Bug Fixes

- An operation-based `include` runs after macros, so operations a macro retags keep their schemas. ([#4833](https://github.com/kubb-labs/kubb/pull/4833))

### @kubb/mcp

#### Features

- `kubb_generate`, `kubb_validate`, and `kubb_init` refuse a git input and paths outside the working directory, and read remote specs from public hosts only. ([#4831](https://github.com/kubb-labs/kubb/pull/4831))

#### Bug Fixes

- `kubb_generate` returns at most 30,000 characters, with the diagnostics first. ([#4834](https://github.com/kubb-labs/kubb/pull/4834))

### @kubb/renderer-jsx

#### Features

- A component that returns a Promise, a React element, or a plain object fails with `KUBB_RENDER_FAILED`. Keep components synchronous and set `jsxImportSource` to `@kubb/renderer-jsx`. ([#4834](https://github.com/kubb-labs/kubb/pull/4834))

### @kubb/studio

#### Bug Fixes

- An agent no longer sends Kubb Studio the fragment of a URL input or query parameters that look like credentials, such as `token` or `X-Amz-Signature`. ([#4831](https://github.com/kubb-labs/kubb/pull/4831))
- An agent refuses an `input` URL from Kubb Studio on a host that is not public, such as `localhost`, and a file path that leaves the project through a symlink. Write a private URL as `input` in `kubb.config.ts` to keep using it. ([#4831](https://github.com/kubb-labs/kubb/pull/4831), [#4842](https://github.com/kubb-labs/kubb/pull/4842))
- A failed config save restores the spec files it replaced. ([#4837](https://github.com/kubb-labs/kubb/pull/4837))

### kubb

#### Bug Fixes

- `defineConfig` from `kubb` no longer loads `unplugin-kubb` or `unplugin`. ([#4837](https://github.com/kubb-labs/kubb/pull/4837))

## v5.28.6 — Nov 28, 2026

### @kubb/studio

#### Bug Fixes

- `kubb studio snapshot` builds `dist` with the `tsdown` on `PATH` when the project has none, such as the one kubb-labs/action provides. ([#4830](https://github.com/kubb-labs/kubb/pull/4830))

## v5.28.5 — Nov 28, 2026

### @kubb/studio

#### Features

- With `--allow-read-ast`, Kubb Studio links each schema and operation to the code generated from it. ([#4826](https://github.com/kubb-labs/kubb/pull/4826))

#### Bug Fixes

- An expired or denied `kubb studio` pairing is reported as `KUBB_STUDIO_REFUSED`, with what to do next. ([#4824](https://github.com/kubb-labs/kubb/pull/4824))

## v5.28.4 — Nov 28, 2026

### @kubb/studio

#### Bug Fixes

- `kubb studio snapshot` uploads to the API host of `--url`, such as `https://api.kubb.studio` for `https://kubb.studio`. `KUBB_STUDIO_API_URL` is removed. ([#4823](https://github.com/kubb-labs/kubb/pull/4823))

## v5.28.3 — Nov 27, 2026

### @kubb/cli

#### Bug Fixes

- `kubb studio` prints the agent ID once connected, and `kubb studio status` shows it. Without `--url`, `kubb studio` uses the Studio the project paired with. ([#4817](https://github.com/kubb-labs/kubb/pull/4817))

## v5.28.2 — Nov 27, 2026

### @kubb/cli

#### Features

- An MCP client can pair an agent with Kubb Studio without a person approving it. Set `KUBB_STUDIO_PAIRING_CODE` to the one-time code from the `kubb_studio_connect` MCP tool. ([#4815](https://github.com/kubb-labs/kubb/pull/4815))

  ```shell
  KUBB_STUDIO_PAIRING_CODE=kubb_pair_... npx kubb studio connect --allow-write --no-open
  ```

## v5.28.1 — Nov 27, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Every `pattern` of an `allOf` is kept, so the value must match all of them. ([#4813](https://github.com/kubb-labs/kubb/pull/4813))

  ```diff
  - value: z.string().regex(/^[a-z]*$/)
  + value: z.string().regex(/^[a-z]*$/).regex(/^[^q]*$/)
  ```

## v5.28.0 — Nov 26, 2026

### @kubb/cli

#### Features

- Every `kubb` command ends with the details first, then one summary line, then `Finished in`. `kubb generate` reports files added, modified, deleted, and unchanged, and `--check` lists each out-of-date file once. ([#4811](https://github.com/kubb-labs/kubb/pull/4811))

  ```text
  ✓ Generated 18 files · 54 unchanged (12 via kubb-lock.json)
  ```

- A missing or unknown argument prints the error and a hint to run `--help`, without a stack trace. ([#4811](https://github.com/kubb-labs/kubb/pull/4811))

### @kubb/parser-ts

#### Features

- Inlined files declare a type used more than once a single time, instead of repeating it. A type that refers to itself now inlines too. ([#4810](https://github.com/kubb-labs/kubb/pull/4810))

## v5.27.1 — Nov 26, 2026

### @kubb/ast

#### Bug Fixes

- An inlined import that clashes with a name in the importing file gets an alias, such as `Options as Options2`, instead of declaring `Options` twice. ([#4807](https://github.com/kubb-labs/kubb/pull/4807))

### @kubb/mcp

#### Features

- Add `kubb_diff`, `kubb_add`, `kubb_update`, `kubb_remove`, and `kubb_list`, so an AI client can run every `kubb` command except `studio`. ([#4804](https://github.com/kubb-labs/kubb/pull/4804))
- Breaking: every MCP tool has a `kubb_` prefix, and the parameters have specific names, such as `configPath` for `config` and `inputPath` for `input`. Update any allow list or prompt that names a tool, such as `mcp__kubb__generate` in Claude Code, which is now `mcp__kubb__kubb_generate`. ([#4808](https://github.com/kubb-labs/kubb/pull/4808))

## v5.27.0 — Nov 26, 2026

### @kubb/adapter-oas

#### Bug Fixes

- `enumSuffix` also applies to inline enums on operation parameters and response headers. ([#4792](https://github.com/kubb-labs/kubb/pull/4792))
- An `enum` with a `format`, such as `int32`, becomes a named enum when it has `x-enumNames` or `x-enum-varnames`. With the `@kubb/plugin-ts` defaults, its type is now named `StatusKey` instead of `Status`. ([#4793](https://github.com/kubb-labs/kubb/pull/4793))
- Spec validation uses less memory. ([#4800](https://github.com/kubb-labs/kubb/pull/4800))

### @kubb/cli

#### Features

- `kubb generate` writes `kubb-lock.json` and skips the build when nothing changed. `--check` compares against it, and `--force` generates anyway. Commit the file with your generated code. ([#4791](https://github.com/kubb-labs/kubb/pull/4791))

  ```shell
  kubb generate --force
  ```

- Add `kubb generate --no-lockfile`, which generates without reading or writing `kubb-lock.json`. ([#4802](https://github.com/kubb-labs/kubb/pull/4802))

### @kubb/core

#### Features

- Rename public types and classes to shorter names, such as `KubbOptions` for `CreateKubbOptions` and `Driver` for `KubbDriver`. The old names still work until v6. ([#4801](https://github.com/kubb-labs/kubb/pull/4801))

## v5.26.0 — Nov 25, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Upgrade `@readme/openapi-parser` to 11. ([#4783](https://github.com/kubb-labs/kubb/pull/4783))

### @kubb/cli

#### Features

- Add `kubb generate --check`, which exits with 1 when the generated files on disk are out of date, and `--diff`, which also prints what would change. Neither writes to `output.path`. ([#4787](https://github.com/kubb-labs/kubb/pull/4787))

  ```shell
  kubb generate --check
  ```

### @kubb/kit

#### Bug Fixes

- A `schemaName` entry in `include`, `exclude`, or `override` also covers the schemas that the matched schemas reference. ([#4788](https://github.com/kubb-labs/kubb/pull/4788))

  ```diff
    include: [
      { type: 'schemaName', pattern: '^Pet$' },
  -   { type: 'schemaName', pattern: '^Store$' }, // Pet references Store
    ],
  ```

### @kubb/studio

#### Bug Fixes

- Upgrade `capnweb` to 0.13. ([#4783](https://github.com/kubb-labs/kubb/pull/4783))

## v5.25.1 — Nov 24, 2026

### @kubb/adapter-oas

#### Bug Fixes

- A duplicate `operationId` gets a `_2`, `_3`, … suffix and a `KUBB_DUPLICATE_OPERATION_ID` warning, instead of one operation overwriting the other. ([#4771](https://github.com/kubb-labs/kubb/pull/4771))
- A malformed `$ref`, such as `#/components/schemas/100%`, reports `KUBB_REF_NOT_FOUND` instead of crashing. URL inputs and `$ref` URLs time out after 30 seconds. ([#4766](https://github.com/kubb-labs/kubb/pull/4766), [#4774](https://github.com/kubb-labs/kubb/pull/4774))

### @kubb/cli

#### Bug Fixes

- `kubb init` escapes the paths it writes into `kubb.config.ts`, so a `'` or a Windows path no longer breaks the file. ([#4762](https://github.com/kubb-labs/kubb/pull/4762))
- Telemetry sends only the shape of plugin options, never paths, URLs or secrets. ([#4764](https://github.com/kubb-labs/kubb/pull/4764))

### @kubb/core

#### Bug Fixes

- New warnings `KUBB_SHARED_FILE_MISMATCH`, `KUBB_OUTPUT_PASSES_SKIPPED` and `KUBB_OUTSIDE_OUTPUT`, each hidable with `diagnostics.ignore`. ([#4774](https://github.com/kubb-labs/kubb/pull/4774), [#4778](https://github.com/kubb-labs/kubb/pull/4778))
- An error in a plugin's build hook names that plugin instead of `KUBB_UNKNOWN`. ([#4768](https://github.com/kubb-labs/kubb/pull/4768))

### @kubb/studio

#### Bug Fixes

- Harden what a Studio agent accepts from Studio and keep tokens and error stacks out of its logs. ([#4770](https://github.com/kubb-labs/kubb/pull/4770), [#4778](https://github.com/kubb-labs/kubb/pull/4778))

## v5.25.0 — Nov 24, 2026

### @kubb/core

#### Features

- Add `diagnostics.ignore` to hide warnings and info diagnostics by code. ([#4759](https://github.com/kubb-labs/kubb/pull/4759))

  ```ts
  export default defineConfig({
    diagnostics: { ignore: ['KUBB_UNSUPPORTED_FORMAT'] },
  })
  ```

## v5.24.1 — Nov 24, 2026

### @kubb/adapter-oas

#### Bug Fixes

- In OpenAPI 3.1, an `enum` next to a nullable `type` or a `oneOf`/`anyOf` limits the type to the listed values. ([#4758](https://github.com/kubb-labs/kubb/pull/4758))

## v5.24.0 — Nov 23, 2026

### @kubb/ast

#### Features

- Add `OperationsNode`. A template with `kind: 'Operations'` gets this node instead of an array. ([#4748](https://github.com/kubb-labs/kubb/pull/4748))

  ```diff
  - node.map((operation) => …)
  + node.operations.map((operation) => …)
  ```

### kubb

#### Bug Fixes

- Publish internal `@kubb/*` dependencies with exact versions, so a lockfile refresh no longer mixes releases and fails with `KUBB_ADAPTER_FAILED`. ([#4753](https://github.com/kubb-labs/kubb/pull/4753))

## v5.23.5 — Nov 23, 2026

### @kubb/core

#### Bug Fixes

- A generator can return a single `FileNode`, so an AST generator no longer has to wrap one file in a list. ([#4737](https://github.com/kubb-labs/kubb/pull/4737))

  ```diff
   schema(node, ctx) {
  -  return [ast.factory.createFile({ ...ctx.file(node), sources })]
  +  return ast.factory.createFile({ ...ctx.file(node), sources })
   },
  ```

### @kubb/kit

#### Bug Fixes

- Add `defineTemplate` and `addTemplate`, so a plugin writes its files with one value per node kind: `'Schema'`, `'Operation'` or `'Operations'`. `defineGenerator`, `addGenerator` and the `Generator` type are deprecated, and existing generators keep working. ([#4741](https://github.com/kubb-labs/kubb/pull/4741))

  ```diff
  - addGenerator(defineGenerator({ name: 'zod', schema(node, ctx) { … } }))
  + addTemplate(defineTemplate({ kind: 'Schema', render(node, ctx) { … } }))
  ```

- `addMacro(...macros)` takes several macros in one call. `setMacros` is deprecated. ([#4742](https://github.com/kubb-labs/kubb/pull/4742))
- Render JSX with `jsxRenderer` when a generator sets no `renderer`. A generator that returns something no renderer can write now logs a warning. ([#4736](https://github.com/kubb-labs/kubb/pull/4736))

## v5.23.4 — Nov 22, 2026

### @kubb/ast

#### Bug Fixes

- Describe imports and exports with `names`, each a type or a value through its `space`. `name`, `isTypeOnly`, `isNameSpace` and `asAlias` are deprecated until v6. ([#4732](https://github.com/kubb-labs/kubb/pull/4732))

  ```diff
  - <File.Import name={['Pet']} path="./models" isTypeOnly />
  + <File.Import names={[{ name: 'Pet', space: 'type' }]} path="./models" />
  ```

- Keep vendor extensions (`x-*` keys) as `extensions` on schema, parameter, request body, response and content nodes. A binary schema becomes a `BlobSchemaNode` that keeps its `contentMediaType` and `contentEncoding` as `content`. ([#4734](https://github.com/kubb-labs/kubb/pull/4734))

## v5.23.3 — Nov 22, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Convert schema and operation names once per run, through the cache in `@kubb/core`. ([#4726](https://github.com/kubb-labs/kubb/pull/4726))

### @kubb/ast

#### Bug Fixes

- `SourceNode` takes `export` and `default`, like `Code` and `Function`. `isExportable` and `isIndexable` are deprecated. ([#4725](https://github.com/kubb-labs/kubb/pull/4725))
- `inline` moves to the file: `<File inline>` marks a file that is never written, and each file that imports from it gets the body it imports. `inline` on `Const`, `Type` and `Function` is deprecated until v6. ([#4728](https://github.com/kubb-labs/kubb/pull/4728))
- `Type` and `TypeNode` take `syntax: 'interface'`. ([#4725](https://github.com/kubb-labs/kubb/pull/4725))
- Speed up import merging on large specs. ([#4729](https://github.com/kubb-labs/kubb/pull/4729))

### @kubb/cli

#### Bug Fixes

- Use `yuku` 0.28 instead of the deprecated `yuku-parser` and `yuku-codegen`. Parsing is about twice as fast. ([#4731](https://github.com/kubb-labs/kubb/pull/4731))
- Hash the previous output for the "File changes" summary in about half the time. ([#4726](https://github.com/kubb-labs/kubb/pull/4726))

### @kubb/core

#### Bug Fixes

- Add `ctx.getFile(path)`, which returns a file as the build holds it now. Use it in place of `ctx.driver.fileManager.files`. ([#4725](https://github.com/kubb-labs/kubb/pull/4725))

### @kubb/renderer-jsx

#### Bug Fixes

- Add `Code`, `Raw` and `Origin` for source blocks that `Const`, `Type` and `Function` cannot express. `File.Source` is deprecated. ([#4725](https://github.com/kubb-labs/kubb/pull/4725))

## v5.23.2 — Nov 22, 2026

### @kubb/ast

#### Bug Fixes

- Printer handlers and the root `print` override get their context as the second argument, so they can be arrow functions. ([#4708](https://github.com/kubb-labs/kubb/pull/4708))
- `printer.print(node)` and `printer.transform(node)` no longer take options. Use `printer.with(options).print(node)`. ([#4701](https://github.com/kubb-labs/kubb/pull/4701))

### @kubb/core

#### Bug Fixes

- Move resolvers, generators and macros to `@kubb/kit`. The old `@kubb/core` exports stay until v6 as stubs that throw `KUBB_MOVED_TO_KIT`. ([#4698](https://github.com/kubb-labs/kubb/pull/4698))

  ```diff
  - import { createResolver, defineExtension, defineGenerator } from '@kubb/core'
  + import { createResolver, defineExtension, defineGenerator } from 'kubb/kit'
  ```

- `PluginType` from `@kubb/core` takes only the name, options and resolved options. Import it from `@kubb/kit` to also pass the resolver and printer. ([#4713](https://github.com/kubb-labs/kubb/pull/4713))
- Keep `KubbDriver.getResolver` as a deprecated method until v6, so published plugins that call `ctx.driver.getResolver(name)` keep working. ([#4723](https://github.com/kubb-labs/kubb/pull/4723))
- Add `memo.get`, `memo.set` and `memo.has`. ([#4696](https://github.com/kubb-labs/kubb/pull/4696))
- Add `withContext(ctx, fn)`. Plugin hooks, visit hooks and `setup` run with the plugin context, so composables such as `memo()` and `useKubb()` work there. ([#4705](https://github.com/kubb-labs/kubb/pull/4705)) ([#4706](https://github.com/kubb-labs/kubb/pull/4706)) ([#4707](https://github.com/kubb-labs/kubb/pull/4707))
- Add the plugin visit hooks `kubb:plugin:visit:start`, `:schema`, `:operation` and `:end`. ([#4697](https://github.com/kubb-labs/kubb/pull/4697))

### @kubb/kit

#### Bug Fixes

- Add `setPrinter`, so a plugin registers its printer once and generators read it as `ctx.printer`. ([#4701](https://github.com/kubb-labs/kubb/pull/4701))
- Add `getResolver(name)`, the `file()` composable and `ctx.file(node)`. ([#4698](https://github.com/kubb-labs/kubb/pull/4698)) ([#4718](https://github.com/kubb-labs/kubb/pull/4718))
- Add `from`, `provide` and `code`, so a generator imports another plugin's names without looking up its files. ([#4719](https://github.com/kubb-labs/kubb/pull/4719))
- Generators and the printer factory run with the generator context, so `this`, `ctx` and `useKubb()` are the same object. ([#4709](https://github.com/kubb-labs/kubb/pull/4709))
- Add `addGenerator`, `setResolver`, `addMacro`, `setMacros` and `setPrinter` as methods on the setup context. ([#4714](https://github.com/kubb-labs/kubb/pull/4714))

### @kubb/plugin-barrel

#### Bug Fixes

- Read the plugin's resolver from the running `kubb:plugins:end` hook. ([#4711](https://github.com/kubb-labs/kubb/pull/4711))

### kubb

#### Bug Fixes

- Depend on exact `@kubb/core` and `@kubb/kit` versions, so upgrading `kubb` moves both together. ([#4715](https://github.com/kubb-labs/kubb/pull/4715))

## v5.23.1 — Nov 19, 2026

### @kubb/core

#### Bug Fixes

- Make resolver parts reusable across plugins with `defineResolver` and a list of parts in `setResolver`. ([#4688](https://github.com/kubb-labs/kubb/pull/4688))

## v5.23.0 — Nov 19, 2026

### @kubb/ast

#### Features

- Remove the `ast` helpers that only code-generation plugins use, such as `ast.auth`, `ast.server` and most of `ast.http`. This is a breaking change for plugins that call them. ([#4687](https://github.com/kubb-labs/kubb/pull/4687))
- Add `ast.schema.is(node, kind, { follow })` and related node helpers. `ast.schema.isString` is deprecated. ([#4683](https://github.com/kubb-labs/kubb/pull/4683))
- Printer handlers can pass options to one child with `this.transform(node, options)`. ([#4686](https://github.com/kubb-labs/kubb/pull/4686))
- Import each `ast.*` namespace from its own path, such as `@kubb/ast/http`. ([#4687](https://github.com/kubb-labs/kubb/pull/4687))

### @kubb/core

#### Bug Fixes

- Export the `PluginOptions` and `ResolvedPluginOptions` types. ([#4679](https://github.com/kubb-labs/kubb/pull/4679))

### @kubb/renderer-jsx

#### Features

- `Const`, `Type` and `Function` in a `File` register their own source block. Add a `Schema` component. `File.Source` is deprecated. ([#4684](https://github.com/kubb-labs/kubb/pull/4684))

## v5.22.0 — Nov 19, 2026

### @kubb/cli

#### Features

- Add `shared: { path }`. Schemas that several configs in an array define identically are generated once under that path, and every other generated file imports them from there. ([#4352](https://github.com/kubb-labs/kubb/pull/4352))

### @kubb/core

#### Features

- Add `shared: { path }`. Schemas that several configs in an array define identically are generated once under that path, and every other generated file imports them from there. ([#4352](https://github.com/kubb-labs/kubb/pull/4352))

  ```ts
  const shared = { path: './src/gen/common' }

  export default defineConfig([
    { input: './animals.json', output: { path: './src/gen/animals' }, shared, plugins: [pluginTs()] },
    { input: './fruits.json', output: { path: './src/gen/fruits' }, shared, plugins: [pluginTs()] },
  ])
  ```

### @kubb/plugin-barrel

#### Features

- Add `shared: { path }`. Schemas that several configs in an array define identically are generated once under that path, and every other generated file imports them from there. ([#4352](https://github.com/kubb-labs/kubb/pull/4352))

### @kubb/studio

#### Features

- Add `shared: { path }`. Schemas that several configs in an array define identically are generated once under that path, and every other generated file imports them from there. ([#4352](https://github.com/kubb-labs/kubb/pull/4352))

### unplugin-kubb

#### Features

- Add `shared: { path }`. Schemas that several configs in an array define identically are generated once under that path, and every other generated file imports them from there. ([#4352](https://github.com/kubb-labs/kubb/pull/4352))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.21.2 — Nov 18, 2026

### @kubb/ast

#### Features

- Add `ast.json.stringify` and `ast.json.parse` to cache a parsed spec or send it to another thread or process.

  - `ast.json.stringify(input)` writes every schema a ref points at once. A plain `JSON.stringify(input)` writes it again at every ref, which made a 618-schema spec 76 MB instead of 10 MB.
  - `ast.json.parse(text)` returns the `InputNode`, with refs to one schema sharing one object again.

  ```ts
  import { ast } from 'kubb/kit'

  const text = ast.json.stringify(input)
  const restored = ast.json.parse(text)
  ```

  ([#4663](https://github.com/kubb-labs/kubb/pull/4663))

### @kubb/core

#### Features

- Add `beta` to `kubb-extension.json` and `ExtensionManifest`. Set `"beta": true` while an extension is in beta. kubb.dev and Kubb Studio then show a Beta badge next to its name. ([#4671](https://github.com/kubb-labs/kubb/pull/4671))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.21.1 — Nov 17, 2026

### @kubb/core

#### Bug Fixes

- Generators can read every schema in the spec from `ctx.schemas`. `ctx.driver` is deprecated: use `ctx.schemas`, `ctx.getPlugin`, `ctx.getResolver` and `ctx.memo` instead. It will be removed in the next major version. ([#4655](https://github.com/kubb-labs/kubb/pull/4655))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.21.0 — Nov 16, 2026

### @kubb/adapter-oas

#### Features

- `type: string, format: byte` is now a `string` instead of a `Blob`. OpenAPI defines `byte` as base64-encoded text, and `contentEncoding: base64` already gave a `string`. Generated types change: fields that were `Blob` are now `string`, and `plugin-zod` now emits `z.base64()` for them. ([#4651](https://github.com/kubb-labs/kubb/pull/4651))

#### Bug Fixes

- Use `@scalar/openapi-upgrader` 0.4.9. ([#4646](https://github.com/kubb-labs/kubb/pull/4646))

### unplugin-kubb

#### Bug Fixes

- `kubb/farm` and `unplugin-kubb/farm` now work with Farm 2. The `@farmfe/core` peer range is `^1.7.0 || ^2.0.0`, so Farm 1 projects keep working. ([#4647](https://github.com/kubb-labs/kubb/pull/4647))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.20.3 — Nov 16, 2026

### unplugin-kubb

#### Bug Fixes

- An import of a config's `input` file now loads as a spec module whatever its name, so `import { Pet } from './my-api.openapi.json'` works when `input` is `./my-api.openapi.json`. Before, only `*.openapi.yaml` and `*.openapi.yml` imports loaded. Other specs still need one of those names.

  Spec modules load as JavaScript in every bundler, so esbuild, Rolldown and Vite no longer parse a `.json` spec as JSON. If your app imports its `input` file as plain JSON data, that import now returns the generated module instead. ([#4644](https://github.com/kubb-labs/kubb/pull/4644))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.20.2 — Nov 15, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Rewrite the docs these packages ship for kubb.dev to lead with tables and examples. Each overview shows a config and its generated output, the adapter options are grouped by what they change, and the barrel docs now state that types go in a separate `export type` statement and that a path outside the output root fails with `KUBB_PATH_TRAVERSAL`. ([#4634](https://github.com/kubb-labs/kubb/pull/4634))

### @kubb/cli

#### Bug Fixes

- The CLI now sends its anonymous telemetry from a detached process, so `kubb generate`, `validate`, `mcp`, and `studio` exit as soon as their work is done. Before, the process waited up to a second for the request, about 350–500 ms on a typical connection. ([#4632](https://github.com/kubb-labs/kubb/pull/4632))

### @kubb/core

#### Bug Fixes

- Fix three JSDoc comments to match the code. `GeneratorContext.root` is the build's output directory, the same for every plugin, not the current plugin's folder. The default `group.name` for `path` groups camelCases the first path segment. `Adapter.sources` no longer claims that a watcher rebuilds from it: `kubb generate --watch` watches only `input`. ([#4634](https://github.com/kubb-labs/kubb/pull/4634))

### kubb

#### Bug Fixes

- `kubb` now depends on `@kubb/kit` and `@kubb/renderer-jsx` with a caret range, like `@kubb/core`, so a plugin built against a newer patch or minor shares one copy with `kubb` instead of installing a second one. ([#4628](https://github.com/kubb-labs/kubb/pull/4628))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.20.1 — Nov 14, 2026

### @kubb/cli

#### Bug Fixes

- `kubb studio` keeps the agent key in the system keychain: macOS Keychain, Windows Credential Manager, or Secret Service on Linux. ([#4624](https://github.com/kubb-labs/kubb/pull/4624))
- Without a keychain, such as in CI or a container, the key stays next to the token as before.
- A key stored by an earlier release moves to the keychain on the next token refresh.

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.20.0 — Nov 14, 2026

### @kubb/adapter-oas

#### Features

- Add `pathParamsCasing: 'camelcase'` to `adapterOas()`. It renames path parameters and their `{placeholder}` in the operation path, so `GET /pets/{pet-id}` is called as `getPet({ path: { petId } })`. ([#4621](https://github.com/kubb-labs/kubb/pull/4621))

  - `{pet-id}`, `{pet_id}`, and `{PetId}` all become `petId`, the name MSW routes and query keys then use too. Colliding names get a counter suffix (`groupId`, `groupId2`).
  - Query, header, cookie, and body names stay as the spec writes them, and the HTTP request is unchanged.
  - `@kubb/kit` adds `Url.toParamNames`, which maps each placeholder to a unique camelCase name.

### @kubb/cli

#### Bug Fixes

- `kubb studio` no longer forgets a token another process stored while its own was being rejected. ([#4622](https://github.com/kubb-labs/kubb/pull/4622))
- Logging out waits for a running credential update.

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.19.2 — Nov 13, 2026

### @kubb/studio

#### Bug Fixes

- `kubb studio` keeps a connected project paired. ([#4619](https://github.com/kubb-labs/kubb/pull/4619))

  - The CLI renews its token once a day while connected.
  - Pairing creates a key that stays on the machine.
  - `@kubb/studio` adds `refreshAgentToken` and `generateAgentKey`.

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.19.1 — Nov 13, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Harden the Kubb Studio agent against specs it does not control. ([#4616](https://github.com/kubb-labs/kubb/pull/4616))

  - On a Studio agent, a `$ref` only reads local files inside the project and the folder of the config's own input file. A sandbox agent reads none, and a managed agent only inside the checkout of a git input. `kubb studio --allow-file-refs` lifts the project limit, and `kubb generate` is unchanged.
  - A URL input no longer reads local files through a `$ref`.
  - A sandbox agent only fetches a URL `$ref` from public addresses, and a managed agent only checks out a git input from them.
  - Only the host's new `agentType` option of `connectAgent`, set to `'sandbox'` or `'global'`, lets Studio read a sandbox's output. Studio's own flag no longer does.
  - Studio can no longer save an `input` outside the project, or an `output.path` outside the output folder.
  - `createKubb` and an adapter's `parse` take `fileRefs`, the folders a `$ref` may read from.

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.19.0 — Nov 13, 2026

### @kubb/core

#### Features

- `memo` now also caches in a store you own: `memo(store, key, compute)` takes a `Map` or `WeakMap` and needs no build. `memo.create()` creates a store, and `memo.create({ weak: true })` one that frees an entry with its key. ([#4612](https://github.com/kubb-labs/kubb/pull/4612))
- `memo.create({ max })` creates a bounded store: it empties itself before the entry that would pass `max`, so a cache in a long-running process cannot grow without end. `max: 1` keeps only the last entry. ([#4614](https://github.com/kubb-labs/kubb/pull/4614))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.8 — Nov 13, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Read a spec faster before parsing: one walk now checks for external refs, `$id` and `$anchor` targets, and Swagger 2.0 path refs, and builds JSON pointers only when a spec has an `$id` or `$anchor`. On large specs the adapter parses about 0.2 s sooner. ([#4610](https://github.com/kubb-labs/kubb/pull/4610))
- Locate diagnostics without parsing the spec a second time. On a 45 MB YAML spec, `kubb generate` prints the same locations about 16 s sooner and peaks about 620 MB lower. A large JSON spec peaks about 70 MB higher. ([#4594](https://github.com/kubb-labs/kubb/pull/4594))

### @kubb/ast

#### Bug Fixes

- Speed up generation on large specs: the AST walk allocates less per node, an enum's literal values are read once per node, and nested barrels compute each file's exports once. ([#4601](https://github.com/kubb-labs/kubb/pull/4601))
- `ast.schema.find` takes an optional `cache` (a `WeakMap` you keep per predicate), so repeated searches with `followRefs` skip parts of the schema graph they already searched. ([#4600](https://github.com/kubb-labs/kubb/pull/4600))

### @kubb/cli

#### Bug Fixes

- Make `kubb generate` start the build as soon as the config loads in an interactive terminal, instead of waiting for the mascot animation to finish. A small spec now finishes about 0.8 seconds sooner, with the same final output. ([#4604](https://github.com/kubb-labs/kubb/pull/4604))
- Make the "File changes" summary faster on a rerun with `output.clean`: hashing each line of the old output no longer copies it into an array of characters, and a regenerated file with a different length skips the SHA-1 check. The summary is the same. ([#4608](https://github.com/kubb-labs/kubb/pull/4608))
- Make `kubb generate` faster on most runs: it asks npm for a newer version at most once every 24 hours, keeps the answer in `~/.kubb/cache`, and never asks in CI. ([#4605](https://github.com/kubb-labs/kubb/pull/4605))
- Rerun `kubb generate` with less memory and time: the "File changes" summary no longer reads the whole output folder up front. ([#4597](https://github.com/kubb-labs/kubb/pull/4597))

  - Add `stored` to `kubb:file:processed`: what the storage held at that path before the write, or `null` when there was nothing.

### @kubb/core

#### Bug Fixes

- Keep each schema's import path and each resolved name for the rest of the build, and look up a `memo` hit with one map read. On the 45 MB Microsoft Graph spec, `kubb generate` uses about 3% less CPU, with the same output. ([#4602](https://github.com/kubb-labs/kubb/pull/4602))
- `kubb generate` writes and compares output files faster: it reads a stored file synchronously, skips the read for a file that is not on disk, and writes through the callback `fs` API instead of `fs/promises`. The files on disk stay the same. ([#4599](https://github.com/kubb-labs/kubb/pull/4599))

### @kubb/kit

#### Bug Fixes

- Make `text.quote` about 13 times faster, with the same output. ([#4594](https://github.com/kubb-labs/kubb/pull/4594))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.7 — Nov 12, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Correct the docs these packages ship for kubb.dev. The adapter's discriminator and enum examples show the real generated output, `unknownType` and `emptySchemaType` describe the schemas they cover, and `parserMd().print` is documented as joining strings. ([#4589](https://github.com/kubb-labs/kubb/pull/4589))

### @kubb/cli

#### Bug Fixes

- `kubb add --dry-run` and `kubb remove --dry-run` now stop after the preview instead of installing packages and editing `kubb.config.ts`. A config function receives the `reporters` selected with `--reporter`, and the `kubb studio snapshot` error names the `--package-version` flag. ([#4591](https://github.com/kubb-labs/kubb/pull/4591))
- `kubb generate --reporter json` now writes the run log to stderr. Stdout still holds only the JSON report. ([#4592](https://github.com/kubb-labs/kubb/pull/4592))

### @kubb/core

#### Bug Fixes

- Add `Kubb.generate(configs)`, which builds every config of a `defineConfig([...])` array and keeps going when one fails. `kubb generate`, `kubb update`, `unplugin-kubb` and `kubb studio snapshot` now use it. ([#4592](https://github.com/kubb-labs/kubb/pull/4592))
- A `type: 'method'` filter now matches in either case, so the documented `pattern: 'GET'` selects operations like `'get'` does. An `override` entry's `output` gets its `mode` from `output.path`, which fixes the `No extname found` crash for `output: { path: 'admin' }`. Core now emits `kubb:generation:summary` after `kubb:generation:end`, and the `KUBB_PATH_TRAVERSAL` message for a resolver `file.path` names the output directory. ([#4591](https://github.com/kubb-labs/kubb/pull/4591))

### @kubb/studio

#### Bug Fixes

- `kubb studio snapshot` now publishes every entry of a `defineConfig([...])` array in one package. `createSnapshot` takes `configs` in place of `config`. ([#4592](https://github.com/kubb-labs/kubb/pull/4592))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.6 — Nov 12, 2026

### @kubb/ast

#### Bug Fixes

- Add shared helpers for plugins: `ast.ref`, `ast.graph`, `ast.schema`, `ast.mediaType`, `ast.http`, `ast.server` and `ast.auth` in `@kubb/ast`, `casing` and `text` in `@kubb/kit`, and `resolver.groupDir` in `@kubb/core`. ([#4583](https://github.com/kubb-labs/kubb/pull/4583))

  - `@kubb/adapter-oas` spreads a form-encoded OpenAPI 3.2 `querystring` object into one query parameter per property.
  - `@kubb/adapter-oas` reads any `application/*+json-seq` type as a stream, and reads `multipart/mixed` as one only when it declares `itemSchema`.
  - `resolver.imports({ checks: true })` skips refs in checks that cannot fail.

  The top-level ref, graph and schema helpers on `ast`, `ast.isHttpOperationNode`, `ast.collectSync`, `ast.optionality`, `ast.extractStringsFromNodes`, `ast.compareEnforce`, `ast.applyMacros`, `ast.nodeKinds`, `ast.schemaTypes`, `ast.findSchema`, `ast.narrowSchema`, `ast.transform`, `ast.collect`, `ast.inlineFiles` (now under `ast.macro`, `ast.node`, `ast.schema` and `ast.file`), `ast.createPrinter` and `ast.defineMacro` (now `createPrinter` and `defineMacro` from `@kubb/kit`), and `camelCase`, `pascalCase`, `extractRefName`, `syncSchemaRef`, `isStringType` and `containsCircularRef` from `@kubb/kit` are deprecated. Each one's JSDoc names its replacement. Kubb v6 removes them.

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.5 — Nov 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Read a `text/event-stream` item whose `event` sits next to payload fields, such as Scalar Galaxy's `{ event, planet, note }`, as the event's `data` instead of the whole event. Before, mocks dropped `planet` and `note`, the type put them on the event, and the client never filled them. An item that declares `data`, or only the SSE fields `event`, `id` and `retry`, is still read as the whole event. ([#4581](https://github.com/kubb-labs/kubb/pull/4581))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.4 — Nov 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Type the `data` of a `text/event-stream` event from its `contentSchema` when the event is a `$ref` to a component, as a `oneOf` member or as the whole `itemSchema`, the same as inline events. The component itself keeps `data` as a string wherever it is used outside the stream. ([#4579](https://github.com/kubb-labs/kubb/pull/4579))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.3 — Nov 11, 2026

### @kubb/ast

#### Bug Fixes

- Sort imports by the specifier written in the file, the POSIX path relative to the importing file, so Windows and macOS/Linux generate the same import order. Parent imports (`../`) now come before sibling imports (`./`). ([#4577](https://github.com/kubb-labs/kubb/pull/4577))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.2 — Nov 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Fix schemas found in real OpenAPI documents. ([#4574](https://github.com/kubb-labs/kubb/pull/4574))

  - An `allOf` member that points at an alias `$ref` gives its properties to a `required`-only sibling, where they were `unknown`.
  - A discriminator member with a nullable enum keeps its own value, where it got the schema name.
  - A boolean schema (`true` or `false`) no longer stops the run.
  - A `content` parameter keeps its `encoding` on the new `ParameterNode.encoding` field.

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.1 — Nov 11, 2026

### @kubb/adapter-oas

#### Bug Fixes

- An operation with an empty `servers` list now gets its path item's servers, since an empty list overrides nothing. ([#4570](https://github.com/kubb-labs/kubb/pull/4570))
- Apply the keywords next to a component schema's `$ref` together with its target. Such a schema used to become a plain copy of the target, so its own `description`, `required`, `properties`, `if`/`then`/`else`, `dependentRequired` and `dependentSchemas` were dropped. An `allOf` next to the `$ref` keeps its members, and an `allOf` member's `conditionals` are no longer replaced by the ones of the schema around it. ([#4570](https://github.com/kubb-labs/kubb/pull/4570))

### @kubb/ast

#### Bug Fixes

- Write a status range in lower case. The adapter turns a response key such as `2XX` into `2xx`, and `StatusCode` lists `2xx` to `5xx`. The response `pointer` keeps the key as the document spells it. `camelCase` and `pascalCase` keep a range such as `2xx` as one word, so `listPets Status 2xx` becomes `listPetsStatus2xx` instead of `listPetsStatus2Xx`. ([#4572](https://github.com/kubb-labs/kubb/pull/4572))
- Cycle detection, `include` filtering and imports now see the schemas inside `conditionals`, `contains` and a string's `content`. `findCircularSchemas` and `collectUsedSchemaNames` follow refs in these fields, so a cycle through them is detected and an `include` filter keeps a schema only they reference. `resolver.imports` and `collectImportedRefNames` add those refs only with `checks: true`, which a plugin that prints these checks passes. `transform` and `collect` still skip these fields. ([#4570](https://github.com/kubb-labs/kubb/pull/4570))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.18.0 — Nov 10, 2026

### @kubb/adapter-oas

#### Features

- Read the OpenAPI 3.0, 3.1 and 3.2 fields the adapter skipped, so plugins get every field that affects generated code. ([#4561](https://github.com/kubb-labs/kubb/pull/4561))

  - `meta` gets `summary`, `termsOfService`, `contact`, `license`, `externalDocs`, `tags` and `auth`. `OperationNode` gets `externalDocs` and `auth`, `ResponseNode` gets `summary`, `headers` and `links`, and `ParameterNode` gets `examples`, `deprecated` and `allowEmptyValue`.
  - Schema nodes get `externalDocs` and `conditionals`, array nodes get `contains`, and string nodes get `content`.
  - A `$ref` to a schema's `$id`, `$anchor` or `$dynamicAnchor`, and a `$dynamicRef`, resolve like a local `$ref`. `$self` sets the base URI that relative `$ref`s resolve against.
  - A discriminator without `propertyName` and a response without `description` parse.
  - Deprecated: `minProperties` and `maxProperties` on object nodes (use `min` and `max`), and `exclusiveMinimum` and `exclusiveMaximum` on number nodes (use `exclusive: { min, max }`). These fields stay filled and are removed in Kubb v6.
  - Removed: `meta.securitySchemes` and `InputSecurityScheme` are replaced by `meta.auth` and `AuthScheme`.

  ```ts
  // before: meta.securitySchemes
  { name: 'api_key', type: 'apiKey', in: 'header', parameterName: 'X-API-Key' }
  // after: meta.auth
  { name: 'api_key', credential: { type: 'apiKey', in: 'header', name: 'X-API-Key' } }
  ```

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.17.1 — Nov 10, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Type a `format: binary` body as a blob when its schema also has a `description`, `title`, `example`, or another annotation. The OpenAPI 3.1 upgrade drops `format: binary` and leaves the annotation, so the body became `unknown`. The annotation is kept on the blob schema. ([#4559](https://github.com/kubb-labs/kubb/pull/4559))
- Give a response without content an empty `contentType` (`''`) instead of the request's media type. A body-less `304` on an operation with a `text/plain` request body was typed as `string`, while the client returns `undefined`. The adapter `contentType` option no longer adds its media type to a response without content either. ([#4559](https://github.com/kubb-labs/kubb/pull/4559))
- Leave array and primitive members of a discriminated `oneOf`/`anyOf` without the discriminant intersection. Only an object can carry the discriminator property, so `ContentDirectory & { type: 'array' }` matched no value and Zod rejected every directory listing. ([#4559](https://github.com/kubb-labs/kubb/pull/4559))
- Report `KUBB_UNSUPPORTED_FORMAT` once per format, at the first schema that uses it, with the number of schemas that use it. The Stripe spec printed 826 warnings for three formats and now prints three. ([#4559](https://github.com/kubb-labs/kubb/pull/4559))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.17.0 — Nov 9, 2026

### @kubb/adapter-oas

#### Features

- Keep `servers` declared on a path item or an operation, such as an upload or streaming host. `OperationNode` gets an optional `servers` field from the operation's `servers`, else its path item's, mapped the same way as `InputMeta.servers`: entries without a `url` are dropped and variable defaults are filled in. The field is absent when neither declares servers, so plugins fall back to the document's servers. ([#4554](https://github.com/kubb-labs/kubb/pull/4554))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.16.1 — Nov 7, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Warn with `KUBB_DUPLICATE_DISCRIMINATOR` when two `oneOf`/`anyOf` members pin the declared `discriminator` property to the same value, pointing at the union in the spec. Such a union can't pick a branch, and Zod's `z.discriminatedUnion` throws `Duplicate discriminator value` on the first parse. ([#4538](https://github.com/kubb-labs/kubb/pull/4538))

### @kubb/kit

#### Bug Fixes

- Keep `macroSimplifyUnion` as a deprecated alias of `macroDedupeUnion`. A plugin built before the rename in 5.16, such as `@kubb/plugin-axios` 5.12, imports the old name and crashed with `Cannot read properties of undefined (reading 'input')` in `composeMacros`. Update the import to `macroDedupeUnion`; the alias goes away in the next major. ([#4552](https://github.com/kubb-labs/kubb/pull/4552))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle), [@tombeckenham](https://github.com/tombeckenham)

## v5.16.0 — Nov 6, 2026

### @kubb/adapter-oas

#### Features

- Read the OpenAPI 3.2 fields for streamed responses, so plugins can type `text/event-stream`, JSON Lines, NDJSON and JSON Text Sequence content. ([#4541](https://github.com/kubb-labs/kubb/pull/4541))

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
  type StreamEvent = { event: 'message_delta'; data?: MessageDelta } | { event: 'ping'; data?: string }
  ```

### @kubb/kit

#### Bug Fixes

- Keep the enum values in a union of a plain scalar and an enum, such as `anyOf: [{ type: string }, { type: string, enum: [gpt-a, gpt-b] }]`. Before, the enum was dropped and the union generated as plain `string` or `z.string()`. With `@kubb/plugin-ts` and `@kubb/plugin-zod` it now generates `(string & {}) | 'gpt-a' | 'gpt-b'` and `z.union([z.string(), z.enum(['gpt-a', 'gpt-b'])])`.

  Rename `macroSimplifyUnion` to `macroDedupeUnion`, since it now only drops repeated union members. Update imports from `kubb/kit` or `@kubb/kit` to the new name. ([#4536](https://github.com/kubb-labs/kubb/pull/4536))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.15.4 — Nov 5, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Drop enum values that break the schema's `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum` or `multipleOf`, so `{ type: integer, enum: [0, 1], minimum: 1 }` generates `1` instead of `0 | 1`. The matching `x-enumNames` and `x-enumDescriptions` entries are dropped with them. ([#4526](https://github.com/kubb-labs/kubb/pull/4526))
- Parse a JSON spec with `JSON.parse`, about ten times faster than `js-yaml` on the same file. A duplicate key in JSON input now keeps the last value, as every JSON parser does, instead of failing with `KUBB_INVALID_DOCUMENT`. YAML input is unchanged and still rejects duplicate keys. ([#4522](https://github.com/kubb-labs/kubb/pull/4522))
- Keep the values of an `enum` that also has a `format`, such as `type: integer, format: int32`. These enums generated as a plain `number` (or `z.int32()`) and now generate a union of their values, such as `0 | 1 | 2`, under the same type name. Enums whose format prints as `Date`, `bigint` or `Blob` are unchanged.

  Keep each `x-enumNames` and `x-enumDescriptions` entry with its own value when the enum holds `null`, such as `enum: [null, 0, 1]`. Before, the names shifted by one and the last one was dropped. ([#4526](https://github.com/kubb-labs/kubb/pull/4526))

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
  - Add the `kubb:file:processed` hook, which carries each file's source as it is handed to the storage. ([#4517](https://github.com/kubb-labs/kubb/pull/4517))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.15.2 — Oct 29, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Publish dependencies on `@kubb/core` and `@kubb/ast` as caret ranges instead of exact versions. A plugin that pulls in a newer `@kubb/parser-ts`, `@kubb/kit`, or `@kubb/renderer-jsx` can now share the project's `@kubb/core` and `@kubb/ast` when the project's version is the same or newer, instead of installing a second copy. ([#4513](https://github.com/kubb-labs/kubb/pull/4513))

### @kubb/ast

#### Bug Fixes

- Remove `InputMeta.circularNames` and `InputMeta.enumNames`, so `InputMeta` only holds plain document metadata. A generator that needs either set builds it once per build with `ctx.memo`:

  ```ts
  const schemas = ctx.driver.inputNode?.schemas ?? []
  const circularNames = ctx.memo('circularNames:set', () => ast.findCircularSchemas(schemas))
  const enumNames = ctx.memo('enumNames:set', () => new Set(schemas.flatMap((schema) => (schema.type === 'enum' && schema.name ? [schema.name] : []))))
  ```

  `BannerMeta` loses both fields too. Kubb Studio now stores and sends `meta` as it is. ([#4508](https://github.com/kubb-labs/kubb/pull/4508))

- Remove exports that nothing in Kubb or the official plugins used, and trim the code behind the rest. Generated output does not change.

  - Remove `ast.forEachChild`, `ast.forEachSchema`, `ast.composeMacros`, `ast.isVirtualFile`, `ast.findCircularSchemasFromGraph`, and the `ParentOf` type. `VisitorContext` is now `{ parent?: Node }`. Use `ast.collect` to walk nodes and `ast.applyMacros` to run macros.
  - Remove `macroRenameSchema` from `kubb/kit`. The macros guide shows its source to copy into your project.
  - Warn with a `DeprecationWarning` when a printer handler returns a TypeScript compiler node to `print` from `@kubb/parser-ts`. Compiler nodes still print, and support for them is removed in the next major; return a string.
  - Remove `Hookable.setMaxListeners` and the `KubbInfoContext`, `KubbSuccessContext`, and `KubbWarnContext` aliases of `KubbMessageContext`.
  - Remove `ctx.cache` and the `NodeCache` type, so `ctx.memo` and `resolver.memo` are the one way to cache. Replace `ctx.cache.ensureItem(key, compute)` with `ctx.memo(key, compute)` and put the node in the key, such as `plugin-ts:imports:${node.operationId}`.
  - Remove the Vitest-backed test helpers: `@kubb/core/mocks`, `@kubb/kit/testing`, and `kubb/kit/testing` are gone, and no package lists Vitest as a peer dependency. Copy the helpers you use from [kubb-labs/plugins](https://github.com/kubb-labs/plugins/blob/main/configs/mocks.ts) into your own test setup. ([#4510](https://github.com/kubb-labs/kubb/pull/4510))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.15.1 — Oct 29, 2026

### @kubb/ast

#### Bug Fixes

- `InputMeta.circularNames` and `InputMeta.enumNames` are now `ReadonlySet<string>` instead of arrays, so a generator calls `ctx.meta.enumNames.has(name)` without building its own set. Code that reads them as arrays needs `.has` instead of `.includes`, `.size` instead of `.length`, and `[...meta.enumNames]` for array methods. `new Set(meta.enumNames)` keeps working. This includes `banner` and `footer` functions, whose `BannerMeta` extends `InputMeta`. Kubb Studio still stores and sends both fields as arrays. ([#4506](https://github.com/kubb-labs/kubb/pull/4506))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.15.0 — Oct 28, 2026

### @kubb/cli

#### Features

- Add `kubb studio permissions` to change the permissions saved for a project. It shows the same list as `kubb studio`, with the saved answers checked, and keeps the pairing. Before, the only way to undo an answer was to edit `credentials.json` or pair again with `kubb studio login`. ([#4489](https://github.com/kubb-labs/kubb/pull/4489))

#### Bug Fixes

- Make `kubb generate` about 0.25 s faster on every run. The update check no longer delays the build: the notice prints at the end only when the registry answered in time. The telemetry request runs in the background with a 1 s cap. `kubb generate` no longer loads the code of the other commands, and source maps load only when `KUBB_DEBUG` is set. ([#4500](https://github.com/kubb-labs/kubb/pull/4500))

### @kubb/core

#### Bug Fixes

- Speed up `output.clean`. Files written into the cleaned output are no longer read back first, and `fsStorage` moves the previous output aside and deletes it in the background while the new files are written. ([#4499](https://github.com/kubb-labs/kubb/pull/4499))

### @kubb/kit

#### Features

- Add `this.memo(key, compute)` to every resolver, one cache per plugin per build, and `ctx.memo` plus the `memo()` composable, one cache per build shared by every plugin. Register a key prefix and its value type in `Kubb.MemoRegistry` to type the value. Export `camelCase` and `pascalCase` from `@kubb/kit` and `@kubb/core`, so a plugin computes each name once per build. Cache `Resolver.resolveName` allocations, `ast.refName`, and the TypeScript parser's relative import paths, and dedent text nodes in one pass. Generated output is unchanged. A large spec generates about 10% faster. ([#4501](https://github.com/kubb-labs/kubb/pull/4501))

#### Bug Fixes

- Speed up `macroSimplifyUnion` on specs whose unions reference large components, with the same output. A union member that is a `$ref` is now compared by its pointer instead of by its whole resolved schema, so a spec such as Stripe's generates in about half the time. ([#4491](https://github.com/kubb-labs/kubb/pull/4491))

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

  Import the generated service with `import { PetService } from './gen/client'` and call `PetService.getPet(...)`. ([#4487](https://github.com/kubb-labs/kubb/pull/4487))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.6 — Oct 27, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Report a `$ref` that Kubb cannot read inside an `x-` vendor extension as a `KUBB_REF_NOT_FOUND` warning instead of an error. Kubb never reads extensions, so such a ref cannot change the output, and a spec like Spotify's no longer fails generation over it. ([#4479](https://github.com/kubb-labs/kubb/pull/4479))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.5 — Oct 27, 2026

### @kubb/core

#### Bug Fixes

- Resolve relative `$ref` files in inline input and parsed objects against `root`, the way a file input already does. A `$ref` to a file or URL Kubb cannot read now reports `KUBB_REF_NOT_FOUND` at the key that holds it, instead of leaving the type as `unknown`. The new `adapter.sources` lists the files and URLs the last parse read, and `generateModule` returns them, so a watcher can rebuild when a `$ref` file changes. ([#4478](https://github.com/kubb-labs/kubb/pull/4478))
- Let `resolveName`'s `normalize` return several names, so a declaration that emits more than one identifier takes a name only when all of them are free. A plugin naming an enum no longer has to allocate its value and its type alias in two passes. ([#4475](https://github.com/kubb-labs/kubb/pull/4475))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.4 — Oct 27, 2026

### @kubb/core

#### Bug Fixes

- Add `Resolver.reserveNames` and `Resolver.resolveName` to prevent duplicate exports. Keys can be strings or arrays. The driver reserves component names after applying macros and filters. ([#4474](https://github.com/kubb-labs/kubb/pull/4474))

### @kubb/kit

#### Bug Fixes

- Prevent union simplification from crashing on large schemas with shared references, including Stripe's OpenAPI specification. ([#4472](https://github.com/kubb-labs/kubb/pull/4472))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.3 — Oct 26, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Preserve parent `required` fields declared in `oneOf` and `anyOf` members without changing the referenced component schemas. ([#4471](https://github.com/kubb-labs/kubb/pull/4471))

### @kubb/kit

#### Bug Fixes

- Drop repeated members from unions, so `oneOf: [string, string, number]` becomes `string | number` for every plugin. ([#4468](https://github.com/kubb-labs/kubb/pull/4468))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.2 — Oct 25, 2026

### @kubb/adapter-oas

#### Bug Fixes

- A schema that is a single-member `allOf` around a `$ref` is no longer resolved to `unknown` as an alias cycle with itself. ([#4464](https://github.com/kubb-labs/kubb/pull/4464))
- An `encoding` style outside the OpenAPI set is no longer carried onto the request body content. ([#4465](https://github.com/kubb-labs/kubb/pull/4465))
- A parameter `style` outside the OpenAPI set is no longer carried onto the parameter. ([#4466](https://github.com/kubb-labs/kubb/pull/4466))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.1 — Oct 25, 2026

### @kubb/adapter-oas

#### Bug Fixes

- An `allOf` member that only holds annotations (`description`, `title`, `example`) or `if`/`then`/`else` no longer becomes `unknown`. The annotations move onto the parent schema. The conditional keywords are dropped, not enforced. ([#4456](https://github.com/kubb-labs/kubb/pull/4456))
- An `allOf` member that only lists `required` next to a `$ref` or properties no longer becomes `unknown`. The listed properties now keep their schema and stay required in the generated types, Zod schemas and fakers. ([#4454](https://github.com/kubb-labs/kubb/pull/4454))
- Discriminator mapping keys now take the type of the discriminator property. An `integer`, `number` or `boolean` discriminator produces `type_id: 1` or `z.literal(1)` instead of the string `'1'`, so the union members no longer collapse to `never` and valid payloads pass validation. ([#4458](https://github.com/kubb-labs/kubb/pull/4458))
- A `$ref` to a path outside `components.schemas`, such as `#/paths/~1foo/get/responses/200/content/application~1json/schema/items`, is now inlined. Before, it was named after its last segment and imported from a file that was never generated, so the output failed to compile. ([#4459](https://github.com/kubb-labs/kubb/pull/4459))
- A child schema that extends a discriminated parent through `allOf` and declares its own discriminator for grandchildren no longer collapses to `never`. The parent's discriminator property now accepts the keys of every level, the child keeps the parent's type, and a grandchild narrows to its own mapping key. ([#4460](https://github.com/kubb-labs/kubb/pull/4460))
- A `const` next to a `$ref` (OpenAPI 3.1) is no longer dropped. The property narrows to the literal, so a `z.discriminatedUnion` over members that pin the discriminator to different values no longer throws `Duplicate discriminator value`. ([#4455](https://github.com/kubb-labs/kubb/pull/4455))
- A Swagger 2.0 spec that uses the same external `$ref` twice inside a response schema no longer fails with `KUBB_REF_NOT_FOUND`. The bundler's second reference pointed at the old `responses/200/schema` location, which the upgrade to 3.x moves, so such references are now inlined before the upgrade. ([#4457](https://github.com/kubb-labs/kubb/pull/4457))
- Two schemas that only `$ref` each other no longer print a self-referencing type such as `export type Baz = Baz`. A chain of pure aliases that leads back to itself now resolves to `unknown`. ([#4461](https://github.com/kubb-labs/kubb/pull/4461))
- An unquoted `swagger: 2.0` (parsed by YAML as the number `2`) is now upgraded like `swagger: '2.0'`, so its `definitions` are no longer dropped. ([#4456](https://github.com/kubb-labs/kubb/pull/4456))

### @kubb/ast

#### Bug Fixes

- Each request body content entry now carries an `encoding` record with the `contentType`, `style`, `explode` and `allowReserved` of every property that sets one in the spec. ([#4463](https://github.com/kubb-labs/kubb/pull/4463))
- A `$ref` to a component whose name contains `/` or `~` now resolves to the same name as the component. The last segment of the pointer is decoded the way the resolver does it: percent-escapes first, then `~1` and `~0` (RFC 6901). Before, `#/components/schemas/a~1b~0c` imported `A1B0C` from a file that was never emitted, because the component itself is `a/b~c` and is emitted as `ABc`. ([#4462](https://github.com/kubb-labs/kubb/pull/4462))

### @kubb/cli

#### Bug Fixes

- `kubb update <id>` now exits with code 1 when it skips a named extension because it needs a newer Kubb or Node.js. Kubb Studio no longer reports such an update as a success. ([#4440](https://github.com/kubb-labs/kubb/pull/4440))

### @kubb/core

#### Bug Fixes

- A loop of schemas that only `$ref` each other now reports a `KUBB_ALIAS_CYCLE` warning, in addition to resolving to `unknown`. ([#4461](https://github.com/kubb-labs/kubb/pull/4461))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.14.0 — Oct 25, 2026

### @kubb/ast

#### Features

- Add inline sources. Files that import a source marked `inline: { expression }` get the expression in place of the name, and a file whose sources are all inline is not written. The parser for the file's extension supplies the language rules through the new `inline` member, which `parserTs` implements. ([#4438](https://github.com/kubb-labs/kubb/pull/4438))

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
  - Keep OpenAPI `propertyNames` schemas on typed object nodes. ([#4437](https://github.com/kubb-labs/kubb/pull/4437))

### @kubb/cli

#### Bug Fixes

- `kubb add` writes parsers into `kubb.config.ts`, and `kubb update <id>` exits with code 1 when the id is not installed. ([#4431](https://github.com/kubb-labs/kubb/pull/4431))
- `kubb add` and `kubb init` edit `kubb.config.ts` without `@kubb/studio`. The config editor uses `yuku-parser` instead of `magicast`.

  Breaking: `applyConfigEdits` and `writeConfigEdits` are now `editConfig` and `editConfigFile`, and the `set` and `remove` operations are now `set-option` and `remove-option`. ([#4433](https://github.com/kubb-labs/kubb/pull/4433))

- `kubb remove` ignores plugins Studio switched off, and `kubb add` stops before installing a parser when there is no config. ([#4435](https://github.com/kubb-labs/kubb/pull/4435))
- Add `kubb remove <id>` and the `--allow-remove` permission for Studio. ([#4431](https://github.com/kubb-labs/kubb/pull/4431))

### @kubb/core

#### Bug Fixes

- Skip the Kubb version check for extensions on a canary build. ([#4436](https://github.com/kubb-labs/kubb/pull/4436))

### @kubb/studio

#### Bug Fixes

- The agent marks each installed extension that ships with `kubb` as `bundled`. ([#4435](https://github.com/kubb-labs/kubb/pull/4435))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.13.0 — Oct 24, 2026

### @kubb/adapter-oas

#### Features

- Require Node.js 22.22+ (chokidar 6) and reject malformed `servers[].url` values (`@readme/openapi-parser` 10). ([#4426](https://github.com/kubb-labs/kubb/pull/4426))

#### Bug Fixes

- Locate warning code frames in JSON specs without re-parsing. ([#4423](https://github.com/kubb-labs/kubb/pull/4423))
- Validate the spec in a worker thread during generation. ([#4421](https://github.com/kubb-labs/kubb/pull/4421))

### @kubb/ast

#### Bug Fixes

- AST nodes and diagnostics point at the spec key they came from, with a new `pointer` prop on `File.Source`. ([#4424](https://github.com/kubb-labs/kubb/pull/4424))
- Speed up generation by 8 to 20% on large specs, with the same output. ([#4415](https://github.com/kubb-labs/kubb/pull/4415))

### @kubb/core

#### Bug Fixes

- Drop `unstorage` and `lru-cache`; `kubbStorage` now only has `getItem`, `setItem` and `removeItem`. ([#4418](https://github.com/kubb-labs/kubb/pull/4418))

### @kubb/mcp

#### Bug Fixes

- Validate tool input with `valibot` instead of `zod`. ([#4417](https://github.com/kubb-labs/kubb/pull/4417))

### @kubb/parser-ts

#### Features

- Drop the TypeScript compiler dependency; printing compiler nodes is deprecated and needs `typescript` installed. ([#4416](https://github.com/kubb-labs/kubb/pull/4416))

### @kubb/studio

#### Bug Fixes

- Make `tsdown` an optional peer; `kubb studio snapshot` needs it installed. ([#4419](https://github.com/kubb-labs/kubb/pull/4419))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.8 — Oct 23, 2026

### @kubb/ast

#### Bug Fixes

- Parameters described with `content` instead of `schema` get their type from the media type's schema instead of `unknown`. `ParameterNode.contentType` holds that media type, so clients can JSON-encode the value. ([#4413](https://github.com/kubb-labs/kubb/pull/4413))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.7 — Oct 23, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Emit schemas declared in nested `$defs` and `definitions` blocks and resolve references to them. ([#4401](https://github.com/kubb-labs/kubb/pull/4401))
- `iri`, `iri-reference`, `base64url`, `jwt`, `ulid`, `iban` and `duration` no longer raise `KUBB_UNSUPPORTED_FORMAT`. Generated output is unchanged. ([#4412](https://github.com/kubb-labs/kubb/pull/4412))
- `uri-reference`, `hostname` and `idn-hostname` map to a string instead of a URL, so `plugin-zod` prints `z.string()` and relative references pass validation. ([#4410](https://github.com/kubb-labs/kubb/pull/4410))

### unplugin-kubb

#### Bug Fixes

- `root` defaults to the folder of `kubb.config.ts` instead of `process.cwd()`. A `*.openapi.yaml` import only uses a config whose `input` is that spec, and fails with `No Kubb config applies to <spec>` when none fits. ([#4409](https://github.com/kubb-labs/kubb/pull/4409))

### Contributors

Thanks to everyone who contributed to this release:

[@jay23606](https://github.com/jay23606), [@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.6 — Oct 23, 2026

### unplugin-kubb

#### Bug Fixes

- Import a `*.openapi.yaml` spec to get the output of every plugin in your config as one module. `kubb()` without a `config` option loads `kubb.config.ts`. ([#4402](https://github.com/kubb-labs/kubb/pull/4402))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.5 — Oct 22, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Parse specs with `js-yaml` first, which loads a 1.4 MB YAML spec in about 105 ms instead of 470 ms. A JSON spec with a duplicate key now fails with `KUBB_INVALID_DOCUMENT`. ([#4398](https://github.com/kubb-labs/kubb/pull/4398))
- `locate` compares the spec text once instead of on every call, so many pointer lookups on one spec run about 9× faster. ([#4394](https://github.com/kubb-labs/kubb/pull/4394))
- Cache the results of `camelCase` and `pascalCase`. ([#4399](https://github.com/kubb-labs/kubb/pull/4399))

### @kubb/ast

#### Bug Fixes

- Builds with `output.mode: 'file'` merge generator results once, which cuts a 1.9 MB spec from 3.3 s to 2.3 s. Named imports can come out in a different order. ([#4396](https://github.com/kubb-labs/kubb/pull/4396))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.4 — Oct 22, 2026

### @kubb/studio

#### Bug Fixes

- Studio can read and edit the root `output` options `barrel`, `format`, `lint`, `clean` and `defaultBanner` through the new `set-output` and `remove-output` config edits. ([#4390](https://github.com/kubb-labs/kubb/pull/4390))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.3 — Oct 22, 2026

### @kubb/core

#### Bug Fixes

- `checkoutGitInput` takes an `authorization` option and `GenerateInput` gains `gitAuth`, so Studio can fetch a private repository without a credential in the input URL. ([#4384](https://github.com/kubb-labs/kubb/pull/4384))

### @kubb/studio

#### Bug Fixes

- Studio can save the spec it sends as the agent's input, behind the new `--allow-save-input` permission. ([#4385](https://github.com/kubb-labs/kubb/pull/4385))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.2 — Oct 22, 2026

### @kubb/studio

#### Bug Fixes

- Studio can install and update registry extensions, behind the new `--allow-install` and `--allow-update` permissions. `kubb add` exits with code 1 when it cannot write the plugin into `kubb.config.ts`. ([#4382](https://github.com/kubb-labs/kubb/pull/4382))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.1 — Oct 22, 2026

### @kubb/core

#### Bug Fixes

- `checkoutGitInput` takes a `publicOnly` option that accepts https repositories on public addresses only. Core also exports `isPublicAddress`. ([#4381](https://github.com/kubb-labs/kubb/pull/4381))

### @kubb/studio

#### Bug Fixes

- A managed agent generates from a spec Studio sends: the document, a URL, or a `git+<repo>#<ref>:<path>` file. ([#4379](https://github.com/kubb-labs/kubb/pull/4379))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.12.0 — Oct 21, 2026

### @kubb/cli

#### Features

- `kubb generate --watch` follows a local `input` file only and no longer polls a URL `input`. A URL or git input is generated once, with a warning, so rerun Kubb after the remote spec changes. ([#4375](https://github.com/kubb-labs/kubb/pull/4375))

### @kubb/core

#### Features

- `input` reads a spec from a git repository with `git+<repo>#<ref>:<path>`. Private repositories use your git credentials and `kubb validate` accepts the same form. ([#4375](https://github.com/kubb-labs/kubb/pull/4375))

### @kubb/parser-ts

#### Bug Fixes

- Load the compiler API from `@typescript/typescript6`, so `print` keeps working next to TypeScript 7. Custom printers import `ts` from that package too. ([#4370](https://github.com/kubb-labs/kubb/pull/4370))

### kubb

#### Bug Fixes

- `defineConfig` reports unknown config keys, such as a misspelled `output.clean`. ([#4376](https://github.com/kubb-labs/kubb/pull/4376))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.6 — Oct 20, 2026

### @kubb/studio

#### Bug Fixes

- Report every entry of a `defineConfig([...])` array to Studio and generate from the entry Studio names. `loadConfig` on `connectAgent` is now `loadConfigs`. ([#4368](https://github.com/kubb-labs/kubb/pull/4368))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.5 — Oct 20, 2026

### @kubb/cli

#### Bug Fixes

- Rework the terminal output of every command: live progress for `kubb generate`, previews for `kubb add`, `kubb update` and `kubb init`, and one-line job logs for `kubb studio`. `kubb update --dry-run` replaces `--check`. ([#4355](https://github.com/kubb-labs/kubb/pull/4355))

### @kubb/core

#### Bug Fixes

- Kubb Studio generates the same code from editor drafts as from the saved `kubb.config.ts`. ([#4364](https://github.com/kubb-labs/kubb/pull/4364))
- Hooks report node counts, each written file and unchanged paths, and `Report` gains `filesUnchanged`. Diagnostics carry a `file:line:column` position. ([#4355](https://github.com/kubb-labs/kubb/pull/4355))

### @kubb/studio

#### Bug Fixes

- Accept `requestedBy` on `startGeneration` and `saveConfig` and name that Studio user in the agent log. ([#4362](https://github.com/kubb-labs/kubb/pull/4362))
- Export `applyConfigEdits`, and `PublishedSnapshot` gains `number` and `webUrl`. ([#4355](https://github.com/kubb-labs/kubb/pull/4355))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.4 — Oct 20, 2026

### @kubb/studio

#### Bug Fixes

- Keep Studio output on disk and make existing output available for review before generating. Read files with `{ jobId, paths }`; `jobType`, `source` and `FileSource` are removed. Upgrade Studio and its agents together. ([#4360](https://github.com/kubb-labs/kubb/pull/4360))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.3 — Oct 19, 2026

### @kubb/studio

#### Bug Fixes

- List existing output files when connecting an agent with read permission and read their contents on demand. ([#4358](https://github.com/kubb-labs/kubb/pull/4358))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.2 — Oct 19, 2026

### @kubb/studio

#### Bug Fixes

- Include existing output files when connecting an agent with read permission. ([#4356](https://github.com/kubb-labs/kubb/pull/4356))
- Refuse a Studio output path that resolves outside the config's output folder with `KUBB_PATH_TRAVERSAL`. ([#4353](https://github.com/kubb-labs/kubb/pull/4353))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.1 — Oct 18, 2026

### @kubb/cli

#### Bug Fixes

- Open `kubb generate` with the Kubb mascot in fixed 256-color codes. CI, AI agents and narrow terminals keep the plain `Kubb CLI vX` line. ([#4350](https://github.com/kubb-labs/kubb/pull/4350))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.11.0 — Oct 16, 2026

### @kubb/core

#### Features

- Filter operations by vendor extension: `include`, `exclude` and `override` accept `{ type: 'extension', key: 'x-…', value? }`. ([#4316](https://github.com/kubb-labs/kubb/pull/4316))

### Contributors

Thanks to everyone who contributed to this release:

[@mohammad-naji7](https://github.com/mohammad-naji7)

## v5.10.4 — Oct 15, 2026

### All packages

#### Bug Fixes

- Keep function and class names in the CommonJS build. ([#4340](https://github.com/kubb-labs/kubb/pull/4340))
- Require Node.js 22.12 or higher. `unplugin-kubb`, the bundler integrations in `kubb` and the test helpers ship as ES modules only; from CommonJS read the plugin from `.default`. ([#4343](https://github.com/kubb-labs/kubb/pull/4343))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.10.3 — Oct 15, 2026

### All packages

#### Bug Fixes

- Ship separate CommonJS type declarations, so `require` consumers get correct types under `moduleResolution: node16` and `nodenext`. `vitest` is an optional peer of `@kubb/core`, `@kubb/kit` and `kubb`. ([#4337](https://github.com/kubb-labs/kubb/pull/4337))

### @kubb/studio

#### Bug Fixes

- Diff large generated files in under a second; `readDiff` pages include `stats` and end on hunk boundaries. ([#4336](https://github.com/kubb-labs/kubb/pull/4336))
- Send generation events to Studio while the run is in progress. ([#4338](https://github.com/kubb-labs/kubb/pull/4338))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.10.2 — Oct 15, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Declare `@kubb/core` as a dependency, so the published types resolve under pnpm and other strict installers. ([#4332](https://github.com/kubb-labs/kubb/pull/4332))

### @kubb/core

#### Bug Fixes

- Diagnostics say why a build failed and how to fix it. A plugin listed twice in `plugins` now fails. ([#4329](https://github.com/kubb-labs/kubb/pull/4329))

### @kubb/studio

#### Bug Fixes

- Report the editable parts of an object option that also holds code, so Studio can edit `output.path` and keep `banner` as it is. ([#4330](https://github.com/kubb-labs/kubb/pull/4330))
- Add `readDiff` to the agent, so Studio shows the diff of a large generated file page by page. `@kubb/studio/protocol` exports `AgentMessage`, `FileSource` and `AgentPermission` const enums instead of loose constants. ([#4333](https://github.com/kubb-labs/kubb/pull/4333))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.10.1 — Oct 15, 2026

### @kubb/cli

#### Bug Fixes

- Telemetry reports `kubb.tty` and, for `kubb mcp`, the name of the connected MCP client. `startServer` in `@kubb/mcp` returns the server. ([#4325](https://github.com/kubb-labs/kubb/pull/4325))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.10.0 — Oct 15, 2026

### @kubb/adapter-oas

#### Features

- Keep server variables on `InputMeta.servers`. `InputServer` gains an optional `variables` field with the source URL template's variables, copied as-is next to the resolved `url`, so a consumer can tell a templated server from a literal one. It is absent when the server declares no variables. ([#4315](https://github.com/kubb-labs/kubb/pull/4315))

#### Bug Fixes

- Carry vendor extensions on the AST. `OperationNode` and `InputMeta` gain an optional `extensions` bag with every `x-*` key copied as-is, set only when the source has one. The OAS adapter fills it from the operation object and the document root, so plugins can read keys like `x-org-ignore` without walking the raw document. Path-level extensions are not copied. ([#4311](https://github.com/kubb-labs/kubb/pull/4311))

### @kubb/cli

#### Bug Fixes

- Remove `KUBB_AGENT_TOKEN` from `kubb studio`. The CLI now connects only through a paired machine, and in CI you run `kubb studio snapshot` with `KUBB_TOKEN` instead. ([#4317](https://github.com/kubb-labs/kubb/pull/4317))

### @kubb/studio

#### Features

- Add a separate `allowReadAst` permission (`--allow-read-ast`) for reading the parsed spec. `allowRead` now covers only generated files, so projects that granted `allowRead` before are asked once more about the spec. ([#4320](https://github.com/kubb-labs/kubb/pull/4320))

### Contributors

Thanks to everyone who contributed to this release:

[@mohammad-naji7](https://github.com/mohammad-naji7), [@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.6 — Oct 15, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Keep `allowReserved` on parameters as `ParameterNode.allowReserved`. ([#4304](https://github.com/kubb-labs/kubb/pull/4304))

### @kubb/ast

#### Bug Fixes

- Keep the JSON Schema `not` keyword as a `not` schema node instead of dropping it. TypeScript output does not change. ([#4308](https://github.com/kubb-labs/kubb/pull/4308))
- Keep every `Heading`, `Paragraph`, `List`, `Callout` and `Frontmatter` in a markdown file instead of only the first of each kind. ([#4302](https://github.com/kubb-labs/kubb/pull/4302))

### Contributors

Thanks to everyone who contributed to this release:

[@mohammad-naji7](https://github.com/mohammad-naji7), [@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.5 — Oct 15, 2026

### @kubb/studio

#### Bug Fixes

- Agents with `--allow-read` return the Kubb AST through `readInput`, so Kubb Studio can describe your API. `InputMeta` gains `servers` and `securitySchemes`. ([#4300](https://github.com/kubb-labs/kubb/pull/4300))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.4 — Oct 14, 2026

### @kubb/adapter-oas

#### Bug Fixes

- `datetime` schema nodes always set both `offset` and `local`, and circular schemas are found through the shared `@kubb/ast` graph. ([#4293](https://github.com/kubb-labs/kubb/pull/4293))

### @kubb/ast

#### Bug Fixes

- Remove `OutputNode`, `createOutput`, `ast.factory.update`, `InferSchemaNode` and the `@kubb/ast/types` subpath. `Ipv4SchemaNode` and `Ipv6SchemaNode` become `'ipv4' | 'ipv6'` scalars. Add `ast.refName(ref)`. ([#4293](https://github.com/kubb-labs/kubb/pull/4293))

### @kubb/cli

#### Bug Fixes

- Load the config with one loader and drop the `unconfig` dependency. Config discovery is unchanged. ([#4293](https://github.com/kubb-labs/kubb/pull/4293))

### @kubb/core

#### Bug Fixes

- `createAdapter`, `defineParser` and `definePlugin` accept only the definition object; use `defineExtension`. Remove `Storage.existsItem`, `FileManagerHooks`, `FileManager#hooks` and `applyConfigDefaults`. ([#4293](https://github.com/kubb-labs/kubb/pull/4293))

### @kubb/kit

#### Bug Fixes

- `Url.toGroupedTemplateString` uses dot access for path parameters named like reserved words. ([#4293](https://github.com/kubb-labs/kubb/pull/4293))

### @kubb/mcp

#### Bug Fixes

- `generate` finds the config the way `kubb generate` does, and `init` hands plugin installs to `kubb add`. ([#4293](https://github.com/kubb-labs/kubb/pull/4293))

### @kubb/parser-md

#### Bug Fixes

- `parserMd().print` takes markdown strings and reads frontmatter from `file.meta.frontmatter`. ([#4293](https://github.com/kubb-labs/kubb/pull/4293))

### @kubb/renderer-jsx

#### Bug Fixes

- Remove the `@kubb/renderer-jsx/types` subpath; import types from the root. Component props are the matching `@kubb/ast` node fields. ([#4293](https://github.com/kubb-labs/kubb/pull/4293))

### unplugin-kubb

#### Bug Fixes

- Print the `kubb generate` summary after a build and apply the `defineConfig` defaults. Remove the `unplugin-kubb/types` and `unplugin-kubb/unpluginFactory` subpaths and the `BarrelType` re-export. ([#4293](https://github.com/kubb-labs/kubb/pull/4293))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.3 — Oct 14, 2026

### @kubb/cli

#### Bug Fixes

- `kubb add` without an id asks which extension to add from the registry, and `kubb update` asks which updates to install. ([#4291](https://github.com/kubb-labs/kubb/pull/4291))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.2 — Oct 13, 2026

### @kubb/core

#### Bug Fixes

- Fix `readInstalledPackages` throwing when `root` is a relative path, which made CI snapshots fail. ([#4288](https://github.com/kubb-labs/kubb/pull/4288))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.1 — Oct 13, 2026

### @kubb/adapter-oas

#### Bug Fixes

- Parse OpenAPI 3.2 `query` operations (HTTP `QUERY`) instead of dropping them. ([#4285](https://github.com/kubb-labs/kubb/pull/4285))

### @kubb/ast

#### Bug Fixes

- Remove `defineNode`, `NodeDef`, `nodeDefs` and the `*Def` objects. `StatusCode` accepts any three-digit status string. ([#4278](https://github.com/kubb-labs/kubb/pull/4278))

### @kubb/cli

#### Bug Fixes

- `kubb init` takes its plugins from the Kubb registry and stops before installing when a plugin's dependencies are missing. ([#4275](https://github.com/kubb-labs/kubb/pull/4275))

### @kubb/core

#### Bug Fixes

- Report extension crashes as `KUBB_PLUGIN_FAILED`, `KUBB_ADAPTER_FAILED` or `KUBB_PARSER_FAILED` with a link to the extension's issue tracker from `meta.issues`. ([#4279](https://github.com/kubb-labs/kubb/pull/4279))
- Rename `PluginFactoryOptions` to `PluginType`. Remove `KubbDriver.dispatch` and `KubbDriver.hasHookGenerators`. ([#4278](https://github.com/kubb-labs/kubb/pull/4278))
- Add `optionalDependencies` to `kubb-extension.json` and reject an unknown `role`. ([#4275](https://github.com/kubb-labs/kubb/pull/4275))

### @kubb/kit

#### Bug Fixes

- Remove `Url.toTemplateString` and `Url.toObject`. ([#4278](https://github.com/kubb-labs/kubb/pull/4278))

### @kubb/studio

#### Bug Fixes

- Config edits and `readConfig` cover the adapter and parsers, so Studio can edit and save their options. ([#4282](https://github.com/kubb-labs/kubb/pull/4282), [#4276](https://github.com/kubb-labs/kubb/pull/4276))
- A `null` option value from Studio unsets the value from `kubb.config.ts` for that generate. ([#4278](https://github.com/kubb-labs/kubb/pull/4278))

### Contributors

Thanks to everyone who contributed to this release:

[@mohammad-naji7](https://github.com/mohammad-naji7), [@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.9.0 — Oct 13, 2026

### @kubb/cli

#### Features

- The [Kubb registry](/extensions) is stable. [`kubb add`](/docs/5.x/reference/commands/add) installs a reviewed plugin, adapter, or parser at the version the registry pins, [`kubb update`](/docs/5.x/reference/commands/update) moves installed extensions to that version, and `kubb list` shows what is installed. Registry support landed across 5.8.1 to 5.8.4.

### unplugin-kubb

#### Bug Fixes

- Generate once per build in every bundler. webpack and Rspack no longer rebuild forever in watch mode with `output.clean`, and Astro no longer generates twice. ([#4266](https://github.com/kubb-labs/kubb/pull/4266))
- Register the Nuxt module with the Rspack builder too, and generate only in the client build of `nuxt build`. The module now needs `@nuxt/kit` 3.14 or later. ([#4266](https://github.com/kubb-labs/kubb/pull/4266))
- Fail the build when `config` is missing, and log `✗ Generation failed` when generation fails. ([#4266](https://github.com/kubb-labs/kubb/pull/4266))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.8.4 — Oct 13, 2026

### @kubb/core

#### Features

- Registry entries can pin a GitHub release. `kubb add` and `kubb update` install it as `github:<owner>/<repo>#<commit>`. ([#4264](https://github.com/kubb-labs/kubb/pull/4264))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.8.3 — Oct 13, 2026

### @kubb/core

#### Features

- Add `maintainers` and `dependencies` to `kubb-extension.json`. Each package now ships its overview, options page, and guides in a `docs/` folder. ([#4260](https://github.com/kubb-labs/kubb/pull/4260))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.8.2 — Oct 13, 2026

### @kubb/core

#### Features

- Add [`defineExtension`](/docs/5.x/reference/kit/extensions) to define a plugin, an adapter, or a parser. `definePlugin`, `defineParser`, and `createAdapter` still work but are deprecated. ([#4258](https://github.com/kubb-labs/kubb/pull/4258))

  ```ts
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

### @kubb/cli

#### Features

- Add `kubb add`, `kubb update`, and `kubb list` to install and update extensions from the Kubb registry. ([#4253](https://github.com/kubb-labs/kubb/pull/4253))

### @kubb/core

#### Features

- Add the `kubb-extension.json` manifest. Studio runs installed third-party plugins that ship one. ([#4253](https://github.com/kubb-labs/kubb/pull/4253))
- `createAdapter` takes an object with `meta`, `setup`, and `build`, like `definePlugin`. `defineParser` takes `build` instead of `setup`. ([#4249](https://github.com/kubb-labs/kubb/pull/4249))

#### Bug Fixes

- Remove the options `schema` from `definePlugin` and `@kubb/kit/options`, both added in 5.8.0. Type plugin options with TypeScript and apply their defaults in `setup`. ([#4252](https://github.com/kubb-labs/kubb/pull/4252))

### @kubb/plugin-barrel

#### Bug Fixes

- A `barrel: false` plugin that writes to the output root no longer removes the other plugins' barrels. ([#4254](https://github.com/kubb-labs/kubb/pull/4254))
- A plugin without `output.path` no longer takes over the other plugins' barrels. ([#4255](https://github.com/kubb-labs/kubb/pull/4255))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.8.0 — Oct 12, 2026

### @kubb/core

#### Features

- Add an options `schema` to `definePlugin`, and shared Zod schemas in `@kubb/kit/options`. 5.8.1 removed both. ([#4244](https://github.com/kubb-labs/kubb/pull/4244), [#4245](https://github.com/kubb-labs/kubb/pull/4245))

#### Bug Fixes

- Composables such as `setResolver()` work in plugins that a CommonJS config loads, instead of failing with `KUBB_NO_CONTEXT`. ([#4246](https://github.com/kubb-labs/kubb/pull/4246))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.7.0 — Oct 12, 2026

### @kubb/core

#### Features

- `definePlugin` and `defineParser` accept an object with `meta`, `dependencies`, and `setup(options, kubb)`. The factory form is deprecated. A mismatch in `meta.compatibility` or `dependencies` fails the run with `KUBB_INCOMPATIBLE_EXTENSION`, `KUBB_MISSING_DEPENDENCY`, or `KUBB_INCOMPATIBLE_DEPENDENCY`. ([#4241](https://github.com/kubb-labs/kubb/pull/4241))
- Add composables to `kubb/kit`, such as `addGenerator()`, `setResolver()`, and `useOptions()`, so a plugin can call setup helpers without passing `ctx` around. ([#4240](https://github.com/kubb-labs/kubb/pull/4240))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.6.3 — Oct 12, 2026

### @kubb/core

#### Bug Fixes

- Add `ctx.requirePlugin(name)` and `assertPluginOption()` for plugin setup checks, and `createMockedSetupContext()` in `@kubb/kit/testing` for unit tests. ([#4238](https://github.com/kubb-labs/kubb/pull/4238))

### @kubb/mcp

#### Bug Fixes

- Validate MCP tool arguments with Zod Mini instead of valibot. Invalid arguments now return Zod's error messages. ([#4234](https://github.com/kubb-labs/kubb/pull/4234))

### @kubb/studio

#### Bug Fixes

- Harden the `kubb studio` agent's config edits and sandbox input, and reload JavaScript configs on every generation. ([#4233](https://github.com/kubb-labs/kubb/pull/4233))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.6.2 — Oct 11, 2026

### @kubb/studio

#### Bug Fixes

- `kubb studio snapshot` works when `kubb.config.ts` does not set `storage`, and no longer leaves a temp folder behind. ([#4231](https://github.com/kubb-labs/kubb/pull/4231), [#4229](https://github.com/kubb-labs/kubb/pull/4229))

### Contributors

Thanks to everyone who contributed to this release:

[@stijnvanhulle](https://github.com/stijnvanhulle)

## v5.6.1 — Oct 11, 2026

### @kubb/cli

#### Bug Fixes

- Rebuild once per editor save in `kubb generate --watch`. An atomic save (write a temp file, then rename it) could trigger two rebuilds, because the 100 ms debounce matched chokidar's 100 ms atomic-save window. The debounce is now 250 ms. ([#4227](https://github.com/kubb-labs/kubb/pull/4227), [`4ba64cf`](https://github.com/kubb-labs/kubb/commit/4ba64cf431201531556e41efd7b7ca2ea386d1a9))

### @kubb/core

#### Bug Fixes

- Add `kubbStorage` and `resolveKubbDir` for the files Kubb keeps for itself under `~/.kubb` (or `KUBB_HOME`). The `file` and `html` reporters write through it. ([#4225](https://github.com/kubb-labs/kubb/pull/4225), [`30f9f4d`](https://github.com/kubb-labs/kubb/commit/30f9f4d1bd4bf190564d54b953e8b6e27a558c3a))

### @kubb/studio

#### Bug Fixes

- Connect to Kubb Studio over one WebSocket, and publish CI snapshots in one request. Needs a Kubb Studio release that accepts Kubb 5.6.1 agents. `kubb studio snapshot` drops `--timeout` and the `--allow-*` flags. ([#4225](https://github.com/kubb-labs/kubb/pull/4225), [`30f9f4d`](https://github.com/kubb-labs/kubb/commit/30f9f4d1bd4bf190564d54b953e8b6e27a558c3a))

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

  Formatter and linter detection for `'auto'` also finds a tool installed only in `node_modules/.bin` under `config.root`, the folder the tool then runs from. ([#4218](https://github.com/kubb-labs/kubb/pull/4218), [`0fb79d5`](https://github.com/kubb-labs/kubb/commit/0fb79d56b52c32d621875857135877b26b001ab0))

- Fold single-use helpers and duplicated types in the core driver, resolver, storage and diagnostics. Generated output and the plugin API do not change. ([#4203](https://github.com/kubb-labs/kubb/pull/4203), [`d1b5a6a`](https://github.com/kubb-labs/kubb/commit/d1b5a6a717fde727c0a9c0bfb3ab72aa8e60e844))
- Keep a failing hook listener's error message to the hook name. The message no longer serializes the hook arguments, which could be a whole config or AST subtree. ([#4193](https://github.com/kubb-labs/kubb/pull/4193), [`ee09318`](https://github.com/kubb-labs/kubb/commit/ee09318741f86c00512f3c862e9d0e05aadd6f95))
- Correct doc comments so they match what the code does: `group.name` keeps the first path segment as written for `path` groups, and the `defaultBanner` example shows the banner Kubb writes. ([#4186](https://github.com/kubb-labs/kubb/pull/4186), [`425998f`](https://github.com/kubb-labs/kubb/commit/425998fb04946afc1493f22ee859eadb1f3b8d8c))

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

- Studio runs a generation through `@kubb/core`, so the format, lint, and `output.postGenerate` passes run there too. ([#4214](https://github.com/kubb-labs/kubb/pull/4214), [`56a24f2`](https://github.com/kubb-labs/kubb/commit/56a24f23d7acf8bb13ee279d9f7f0f59e812b1da))

#### Bug Fixes

- Internal cleanup of `@kubb/studio`, including the agent connection and the snapshot upload. ([#4208](https://github.com/kubb-labs/kubb/pull/4208), [#4212](https://github.com/kubb-labs/kubb/pull/4212), [#4191](https://github.com/kubb-labs/kubb/pull/4191))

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

- CLI flags are now kebab-case, matching the convention used by most command-line tools.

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

  ([#4046](https://github.com/kubb-labs/kubb/pull/4046), [`e5ecdda`](https://github.com/kubb-labs/kubb/commit/e5ecdda06acbd3b99c2716384b2a8ac56eedfad8))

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

- Add `kubb studio snapshot` to generate and publish a Kubb Studio snapshot from any CI, not only GitHub Actions.

  - Registers or reuses a CI agent, connects it, queues a snapshot job, and polls until the tarball is ready.
  - Reads the organization CI API key from `--token` or `KUBB_TOKEN`.
  - Detects the calling CI (GitHub Actions, GitLab CI, Bitbucket Pipelines, CircleCI) to reuse one agent per pull or merge request, or takes an explicit `--id` on any other CI.
  - Prints a summary, or one JSON object with `--json` for a script to read.
  - `@kubb/studio` now also exports `createAgent` and `machineTokenFrom`, so a host can register a CI agent without hand-rolling the request.

  ```shell
  KUBB_TOKEN=$KUBB_TOKEN kubb studio snapshot --json
  ```

  ([#4038](https://github.com/kubb-labs/kubb/pull/4038), [`4cd9f5e`](https://github.com/kubb-labs/kubb/commit/4cd9f5e311e5dc6edb14287c13db0a5466b4e892))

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

Read the [release blog post](https://kubb.dev/blog/v5) for the highlights, and the [migration guide](https://kubb.dev/docs/5.x/migrate/from-v4) for the full, per-package breaking-change list and upgrade steps.

For prior releases, see [GitHub Releases](https://github.com/kubb-labs/kubb/releases).
