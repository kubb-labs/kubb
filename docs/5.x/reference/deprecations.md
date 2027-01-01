---
layout: doc
title: Deprecations - APIs removed in Kubb v6
description: Every deprecated Kubb v5 API, the package it ships in, and what to use instead before Kubb v6 removes it.
outline:
  - 2
order: 9
navigation:
  title: Deprecations
  icon: i-iconoir-warning-circle
---

# Deprecations

Kubb v6 removes these APIs. They still work in v5, except the resolver, macro and generator functions in `@kubb/core`, which throw [`KUBB_MOVED_TO_KIT`](/docs/5.x/reference/diagnostics#kubb-moved-to-kit). Five of them report a [`KUBB_DEPRECATED`](/docs/5.x/reference/diagnostics#kubb-deprecated) warning: a config that sets `parsers`, an adapter defined with `build`, a `kubb/kit` plugin that sets `hooks`, a list in a plugin's `resolver` option, and, in the Faker, TypeScript, Valibot, and Zod plugins, a `printer.nodes` handler that does not [import the schema](#schema-imports) it prints or a `resolver` that replaces `imports`.

## Deprecated: parsers {#removed-parsers}

Kubb prints TypeScript and TSX itself, so it no longer needs parsers, and `@kubb/parser-ts` gets no new releases. `parsers: [parserTs()]` with `@kubb/parser-ts` 5.45 still works until Kubb v6. Kubb reads only the `extension` option of each parser and reports a `KUBB_DEPRECATED` warning. `output.extension` wins when both are set.

1. Remove `parsers` and the `@kubb/parser-ts` import from `kubb.config.ts`.
2. Move the `extension` option of `parserTs` or `parserTsx` to [`output.extension`](/docs/5.x/reference/configuration#outputextension). One map covers both, so `parserTsx({ extension: { '.tsx': '.js' } })` becomes a `.tsx` key.

```typescript [kubb.config.ts]
import { defineConfig } from 'kubb/config'

export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen', extension: { '.ts': '.js', '.tsx': '.js' } },
})
```

| Deprecated                                                        | Use instead                                         |
| ----------------------------------------------------------------- | --------------------------------------------------- |
| `parsers`, `parserTs`, `parserTsx`, `@kubb/parser-ts`             | Nothing. Kubb prints `.ts`, `.js`, `.tsx`, `.jsx`.  |
| `parserTs({ extension })`                                         | `output.extension`                                  |
| `parserTs().parse(file)` in tests                                 | `createFilePrinter().print(file)` from `@kubb/core` |
| `fileManager.parse(file, { parsers })`                            | `fileManager.parse(file, { extension })`            |
| `Parser` type                                                     | Nothing                                             |
| `defineExtension({ kind: 'parser' })`                             | A plugin that emits `.ts` or `.tsx` files           |
| `defineParser`, `ParserDefinition`, `ParserFactory`, `InlineHook` | A plugin that emits `.ts` or `.tsx` files           |
| `ast.file.inline`, `InlineLanguage`                               | Nothing. Kubb inlines `.ts` and `.tsx` files itself |

A parser made with `defineExtension({ kind: 'parser' })` or `defineParser` still builds, but Kubb no longer calls its `match` or `parse` during a build. These are removed already:

| Removed                                   | Use instead               |
| ----------------------------------------- | ------------------------- |
| `KUBB_PARSER_FAILED`                      | Nothing                   |
| `kind: 'parser'` in `kubb-extension.json` | `'plugin'` or `'adapter'` |

## Ready for v6 {#ready-for-v6}

Kubb 5.45.3 has the v6 way next to each of these, so a config, a script, or a plugin can switch before the upgrade.

| Deprecated                                                     | Use instead                                                                                  |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `storage` in the config, `fsStorage()`                         | Nothing. Kubb writes to disk.                                                                |
| `memoryStorage()`                                              | [`output.write: false`](/docs/5.x/reference/configuration#outputwrite), then `file.text`     |
| `defineStorage` and the `Storage` type                         | A script that sends each `file.text` where it has to go                                      |
| `kubb.storage`, `storage` in the `kubb:generation:end` payload | `files` in the result of `generate()` and in the same payload                                |
| `cacheStorage` and `resolveCacheDir` from `@kubb/core`         | Nothing. Only Studio used them.                                                              |
| `kubb.build()`                                                 | `kubb.generate({ throwOnError: true })`                                                      |
| `kubb.safeBuild()`                                             | `kubb.generate({ throwOnError: false })`, then check `success`                               |
| `kubb.setup()`, `kubb.driver`, `BuildOutput`                   | `kubb.generate()` and its result                                                             |
| `hooks` on a plugin, such as `kubb:plugins:end`                | Templates, and [`finalize`](/docs/5.x/reference/kit/plugins#finalize) from `setup`           |
| `enforce: 'pre' \| 'post'` on a plugin                         | [`dependencies`](/docs/5.x/reference/kit/extensions#dependencies), or the order in `plugins` |
| `provides` and `requires` in `kubb-extension.json`             | [`dependencies` or `optionalDependencies`](/docs/5.x/reference/kit/manifest#requires)        |
| `media` in `kubb-extension.json`                               | Nothing. Kubb and Studio never showed it.                                                    |

```diff [build.ts]
- import { memoryStorage } from 'kubb/kit'
- const { files, storage } = await createKubb({ input, output: { path: './gen' }, storage: memoryStorage() }).build()
- const source = await storage.readItem(files[0]!.path)
+ const { files } = await createKubb({ input, output: { path: './gen', write: false } }).generate({ throwOnError: true })
+ const source = files[0]!.text
```

- `generate()` returns a failed run as `success: false` in v5 and throws in v6. Pass `throwOnError` to get the same on both.
- Unlike `build()` and `safeBuild()`, `generate()` runs `output.format`, `output.lint`, and `output.postGenerate`, writes [`kubb-lock.json`](/docs/5.x/reference/commands/generate#kubb-lock), and fires the [`kubb:generation:*` hooks](/docs/5.x/reference/kit/hooks#generation-run). `output.write: false` skips the passes and the lockfile.
- A plugin made with `defineExtension` from `@kubb/core`, without `kubb/kit`, has no `finalize` in v5. It keeps its `hooks` until v6.

## Hooks {#hooks}

Kubb v6 calls three hooks. Kubb 5 calls them too, so a listener can move before the upgrade.

| Deprecated                                                                                      | Use instead                                                                                 |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `kubb:build:start`                                                                              | `kubb:plugins:start`                                                                        |
| `kubb:plugins:end`                                                                              | `kubb:plugins:done`, or [`finalize`](/docs/5.x/reference/kit/plugins#finalize) to add files |
| `kubb:files:processing:update`                                                                  | `kubb:file:processed`                                                                       |
| `kubb:build:end`, `kubb:files:processing:end`, `kubb:generation:end`, `kubb:generation:summary` | The result of `kubb.generate()`                                                             |
| `kubb:plugin:setup`                                                                             | A plugin's [`setup`](/docs/5.x/reference/kit/plugins)                                       |
| Every other `kubb:*` hook                                                                       | Nothing in v5. Kubb v6 sends progress as [events](/docs/6.x/reference/kit/hooks#events)     |

The payloads lose the fields that Kubb v6 drops:

| Deprecated                                                                                 | Use instead                                                                                  |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `meta` and `nodeCounts` of `kubb:build:start`                                              | `input` in the result of `kubb.generate()`                                                   |
| `getPlugin` of `kubb:build:start`                                                          | `config.plugins`                                                                             |
| `files` of `kubb:build:start`                                                              | `files` of `kubb:plugins:done`                                                               |
| `upsertFile`                                                                               | The files a plugin returns from [`finalize`](/docs/5.x/reference/kit/plugins#finalize)       |
| `source` of `kubb:file:processed`                                                          | `file.text`                                                                                  |
| `stored` of `kubb:file:processed`                                                          | The files on disk in `kubb:plugins:done`, before Kubb writes them                            |
| `studioVersion` of `studio:connected`                                                      | `versions.studio`                                                                            |
| `organization`, `managed` and `challenge` of `studio:connected`                            | Nothing                                                                                      |
| `debug` of `connectRunner()` and `serveRunner()` in `@kubb/studio`                         | Nothing. Kubb v6 sends no error stacks.                                                      |
| `studio:reconnecting`                                                                      | `retryDelayMs` of `studio:disconnected`                                                      |
| `hooks` of `connectRunner()`, with `studio:connected` and `studio:disconnected`            | Nothing in v5. Kubb v6 returns `events` with the same names                                  |
| `studio:command`                                                                           | Nothing in v5. Kubb v6 sends the event `studio:request:done` with a `message` and a `status` |
| `studio:warn`, `studio:error`                                                              | Nothing in v5. Kubb v6 sends the event `studio:message` with a `level`                       |
| `kubb:generate:schema`, `kubb:generate:operation`, `kubb:generate:operations`              | [`templates`](#plugin-setup) returned from `setup`                                           |
| `ctx.hooks` in a plugin                                                                    | [`finalize`](/docs/5.x/reference/kit/plugins#finalize)                                       |
| `addHooks()`, `removeHook()`, `removeAllHooks()` of `Hookable`                             | `hook()`, which returns the function that removes its listener                               |
| `listenerCount()` of `Hookable`                                                            | Nothing                                                                                      |
| `hooks` of `Diagnostics.emit()`, `runCommand()`, `runOutputPasses()` and a `processOutput` | Nothing in v5. Kubb v6 passes a `run`                                                        |

## @kubb/core {#kubb-core}

| Deprecated                                                                                                             | Use instead                                                                                     |
| ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `definePlugin`                                                                                                         | `defineExtension` with `kind: 'plugin'`                                                         |
| `createAdapter`, also from `kubb/kit`                                                                                  | `defineExtension` with `kind: 'adapter'`                                                        |
| `build` of an adapter                                                                                                  | `match` and `parse` on the definition                                                           |
| `createResolver`, `defineResolver`, `toFilePath`, `Resolver`                                                           | The `kubb/kit` exports                                                                          |
| `setResolver`, `setMacros`, `addMacro`                                                                                 | [`resolver` and `macros`](#plugin-setup) returned from `setup`                                  |
| Options returned from a plugin's `setup`                                                                               | `{ options }` returned from `setup` with `kubb/kit`, or `setOptions(options)` with `@kubb/core` |
| `assertPluginOption`                                                                                                   | The `kubb/kit` export                                                                           |
| `defineGenerator`, `addGenerator`                                                                                      | `defineTemplate` from `kubb/kit`, returned in [`templates`](#plugin-setup)                      |
| `BuildOutput.driver`                                                                                                   | `files`, `input`, `storage`, `kubb.config`                                                      |
| `ctx.driver`                                                                                                           | `schemas`, `getPlugin`, `memo`                                                                  |
| `driver.getResolver(name)`                                                                                             | `ctx.getResolver(name)` in a template or a hook                                                 |
| `driver.inputNode`                                                                                                     | `driver.input.node`                                                                             |
| `adapter.document`, `adapter.sources` (last `parse()`)                                                                 | The `parse()` result, or a plugin's setup context for `document`                                |
| `createStorage`, also from `kubb/kit`                                                                                  | `defineStorage`                                                                                 |
| `defineRenderer`, `createRenderer`, `Renderer`, `RendererFactory`                                                      | Return JSX or `FileNode`s from a [template](/docs/5.x/reference/kit/templates)                  |
| `renderer` in `ctx.dispatch()`                                                                                         | Files in `result`                                                                               |
| `AdapterFactoryOptions`                                                                                                | `AdapterType`                                                                                   |
| `KubbDriver`                                                                                                           | `Driver`                                                                                        |
| `CreateKubbOptions`, also from `kubb`                                                                                  | `KubbOptions`                                                                                   |
| `Exclude`, `Include`                                                                                                   | `Filter`                                                                                        |
| `isAggregation` in a `banner` or `footer` function                                                                     | Nothing. It is always `false`.                                                                  |
| `runHook`, `HookResult`, `RunHookOptions`                                                                              | `runCommand`, `CommandResult`, `RunCommandOptions`                                              |
| `KubbHookStartContext`, `KubbHookLineContext`, `KubbHookEndContext`                                                    | `KubbCommandStartContext`, `KubbCommandLineContext`, `KubbCommandEndContext`                    |
| `printSummary`, `GenerationResult`, `FileChange`, `FileChanges`, `FileStatus`, `Versions`, `Report`, `SummaryRenderer` | `files`, `diagnostics` and `success` in the result of `kubb.generate()`                         |
| `formatFileRow`                                                                                                        | The `@kubb/studio/protocol` export                                                              |
| `DiagnosticError`                                                                                                      | `Diagnostics.Error`, the same class                                                             |
| `position` of `Diagnostics.serialize()`                                                                                | Nothing. The host finds the place in the file                                                   |
| `createFileInliner`, `FileInliner`, `InlineResult`, `InlineTarget`                                                     | Nothing. A build puts inline files in place itself                                              |
| `logLevel`, `kubbStorage`, `resolveKubbDir`, `findDeclarations`                                                        | Nothing. Only the CLI and Kubb Studio used them                                                 |

The deprecated `kubb:hooks:start`, `kubb:hook:start`, `kubb:hook:line`, `kubb:hook:end`, and `kubb:hooks:end` events are removed. Listen to `kubb:commands:start`, `kubb:command:start`, `kubb:command:line`, `kubb:command:end`, and `kubb:commands:end`, which carry the same payloads.

## @kubb/kit {#kubb-kit}

| Deprecated                                | Use instead                                                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `createPrinter`                           | `definePrinter`                                                                                               |
| `definePlugin`                            | `defineExtension` with `kind: 'plugin'`                                                                       |
| `defineGenerator`, `Generator`            | `defineTemplate`, `Template`                                                                                  |
| `GeneratorContext`                        | `TemplateContext`                                                                                             |
| `macroSimplifyUnion`                      | `macroDedupeUnion`                                                                                            |
| `camelCase`, `pascalCase`                 | `casing.camel`, `casing.pascal`                                                                               |
| `extractRefName`                          | `ast.ref.getName`                                                                                             |
| `syncSchemaRef`                           | `ast.ref.mergeSchema`                                                                                         |
| `isStringType`                            | `ast.schema.is(node, 'string')`                                                                               |
| `createRenamer`, `Renamer`                | Nothing for the names of a resolver, which are unique in a file already. Keep your own `Set` for other names. |
| `text.dedent`                             | Nothing. Kubb removes common leading whitespace when it prints a file.                                        |
| `isExtensionManifest`, `manifestProblems` | Nothing. The Kubb CLI and the registry check a manifest.                                                      |
| `provides` in the plugin parts            | [The name of the plugin](#provides)                                                                           |
| `ctx.plugins`                             | `ctx.getPlugin(name)`, or `ctx.config.plugins` for the list                                                   |
| `ctx.warn()`                              | [`Diagnostics.warn()`](/docs/5.x/reference/kit/engine)                                                        |
| `ctx.error()`                             | `Diagnostics.error()`, or throw a `Diagnostics.Error` to stop the plugin                                      |
| `ctx.info()`                              | `Diagnostics.info()`                                                                                          |

v6 types a template's `ctx.printer` as possibly `undefined`, as at runtime without a printer, so check it first.

### Plugin setup {#plugin-setup}

A plugin returns one object with its [parts](/docs/5.x/reference/kit/plugins#plugin-parts) from `setup`. The functions below are also deprecated as methods of the setup context, such as `this.addTemplate`, except `setOptions` and `injectFile`.

Kubb reads a returned object as parts when it has `options`, `templates`, or `finalize` and every key is the name of a part. If your resolved options look like that, wrap them: `{ options: resolvedOptions }`.

| Deprecated                                              | Return from `setup` instead                                                                              |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `return resolvedOptions`, `setOptions(resolvedOptions)` | `options: resolvedOptions`                                                                               |
| `setResolver(resolver)`                                 | `resolver`                                                                                               |
| `addMacro(...macros)`, `setMacros(macros)`              | `macros`                                                                                                 |
| `setPrinter(factory)`                                   | `printer: factory`                                                                                       |
| `addTemplate(template)`                                 | `templates: [template]`                                                                                  |
| `addTemplate(template, { renderer })`                   | `templates: [template]`, with a template that returns JSX or `FileNode`s                                 |
| `renderer` on a generator                               | The same                                                                                                 |
| `addGenerator(generator)`                               | `templates: [template]`, with the generator rewritten as a [template](/docs/5.x/reference/kit/templates) |
| `provide(name, factory, { priority })`                  | [The name of the plugin](#provides)                                                                      |
| `injectFile(file)`                                      | `files: [file]`                                                                                          |

```diff [plugin-example.ts]
  setup({ prefix = '' }) {
-   setResolver(resolver)
-   addTemplate(template)
-   return { prefix }
+   return {
+     options: { prefix },
+     resolver,
+     templates: [template],
+   }
  },
```

- Kubb merges `options` onto the user's options, so a user option that `options` leaves out stays in `ctx.options`. Returning the resolved options dropped it.
- `macros` adds to macros that `addMacro` added. `setMacros` replaced them.
- The `kubb:plugin:setup` hook returns nothing, so move what it registers to `setup`.

### Shared resolvers {#provides}

`provides` lets a plugin offer its resolver under a shared name, such as `types`. Instead, the plugin that reads the resolver picks the plugin and reads it by name:

```diff [plugin-example.ts]
- const types = ctx.from('types').resolver
+ const types = ctx.from(ctx.getPlugin('plugin-ts') ? 'plugin-ts' : 'plugin-example-types').resolver
```

`ctx.from(name)` returns the plugin's own resolver. When `provides` changed that resolver, make the same change in the plugin that reads it.

### Reading the build {#reading-the-build}

Plugin code reads the build only through [`ctx`](/docs/5.x/reference/kit/context). These functions find the running plugin by themselves:

| Deprecated                                                                | Use instead                                                                                |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `useKubb()`, `tryUseKubb()`                                               | The `ctx` argument. Pass it to a [helper](/docs/5.x/reference/kit/context#shared-helpers)  |
| `useConfig()`                                                             | `ctx.config`                                                                               |
| `useOptions()`                                                            | The first argument of `setup`, or `ctx.options` in `kubb:plugin:setup`                     |
| `requirePlugin(name)`                                                     | `ctx.requirePlugin(name)`                                                                  |
| `getResolver(name)`                                                       | `ctx.getResolver(name)`                                                                    |
| `memo(key, fn)`                                                           | `ctx.memo(key, fn)`                                                                        |
| `memo.get`, `memo.set`, `memo.has`                                        | `ctx.memo.get`, `ctx.memo.set`, `ctx.memo.has`                                             |
| `file(node)`                                                              | `ctx.file(node)`                                                                           |
| `from(source)`                                                            | `ctx.from(source)`, also in the [printer factory](/docs/5.x/reference/kit/plugins#printer) |
| `withContext(ctx, fn)`, `kubbContext`                                     | Nothing. A test calls [`render(node, ctx)`](/docs/5.x/reference/kit/context#in-tests)      |
| `this` in `setup`, a hook, a template's `render`, and the printer factory | The `ctx` argument                                                                         |

```diff [resolveClientOperation.ts]
- import { useKubb } from 'kubb/kit'
-
- export function resolveClientOperation(node) {
-   const { resolver } = useKubb()
+ export function resolveClientOperation({ ctx, node }) {
+   const { resolver } = ctx
```

- In a [resolver](/docs/5.x/reference/kit/resolvers#resolver-overrides) and in a [printer handler](/docs/5.x/reference/kit/ast#printer-handlers-and-context), `this` is not the build, so there it stays.
- `memo(store, key, fn)` and `memo.create` need no build, so they stay.
- Hooks such as `kubb:plugins:end` get [`ctx`](/docs/5.x/reference/kit/context#hooks) as their last argument. It is the plugin's own context, while `this` and `useKubb()` can be the context of the plugin that causes the event.
- The setup context has no `getResolver`. Read another plugin's resolver in a template or a later hook, once that plugin is set up.
- The methods of a resolver and macros get no build. Create them in `setup` when they need its options or `ctx.config`.

### Schema imports {#schema-imports}

The [printer handler](/docs/5.x/reference/kit/ast#printer-handlers-and-context) that prints the name of a schema also imports it. A template no longer scans the schema for its imports:

| Deprecated                         | Use instead                                                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| `resolver.imports(options)`        | `this.import` with the import of `ctx.from().resolver.name(schemaName)`, in the `ref` handler |
| `imports` in a `resolver` override | `this.import` in a `ref` handler of `printer.nodes`                                           |

In your own plugin, pass `from` as an [option of the printer](/docs/5.x/reference/kit/plugins#printer):

```diff [printerExample.ts]
  ref(node) {
-   return this.options.resolver.name(ast.ref.getName(node) ?? '')
+   const { name, import: schemaImport } = this.options.from().resolver.name(ast.ref.getName(node) ?? '')
+   if (schemaImport) this.import(schemaImport)
+
+   return name
  }
```

The printers of the Faker, TypeScript, Valibot, and Zod plugins get the result of `ctx.from()` instead, so a `printer.nodes` handler reads `from` without calling it. A `resolver` that replaces `imports` leaves `from` undefined, so remove that override first:

```typescript [kubb.config.ts]
import { ast } from 'kubb/kit'

pluginZod({
  printer: {
    nodes: {
      ref(node) {
        const schema = this.options.from?.resolver.name(ast.ref.getName(node) ?? '')
        if (schema?.import) this.import(schema.import)

        return schema?.name ?? null
      },
    },
  },
})
```

A plugin that reuses one of these printers passes `from: ctx.from()` itself.

## @kubb/ast {#kubb-ast}

| Deprecated                                                                                          | Use instead                                      |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `@kubb/ast/factory`, `/file`, `/graph`, `/http`, `/macro`, `/mediaType`, `/node`, `/ref`, `/schema` | The same name on `ast`, such as `ast.http`       |
| `isBareRef`                                                                                         | `ast.ref.isAlias`                                |
| `mergeRefWithSchema`                                                                                | `ast.ref.mergeSchema`                            |
| `refName`, `resolveRefName`                                                                         | `ast.ref.getName`                                |
| `resolveRef`                                                                                        | `ast.ref.getSchema`                              |
| `RefSchemaNode` `schema` (read)                                                                     | `ast.ref.getTarget`                              |
| `collectImportedRefNames`                                                                           | `ast.graph.getImportedNames`                     |
| `collectSchemaRefs`                                                                                 | `ast.graph.getRefNames`                          |
| `collectUsedSchemaNames`                                                                            | `ast.graph.getUsedNames`                         |
| `findCircularSchemas`                                                                               | `ast.graph.getCircularNames`                     |
| `getSchemaLiteralValues`                                                                            | `ast.schema.getLiterals`                         |
| `inferDiscriminatorPropertyName`                                                                    | `ast.schema.inferDiscriminator`                  |
| `resolveSchemaProperties`                                                                           | `ast.schema.findProperties`                      |
| `optionality`                                                                                       | `ast.schema.applyOptionality`                    |
| `schemaTypes`                                                                                       | `ast.schema.types`                               |
| `findSchema`                                                                                        | `ast.schema.find`                                |
| `narrowSchema`                                                                                      | `ast.schema.narrow`                              |
| `ast.schema.isString`                                                                               | `ast.schema.is(node, 'string')`                  |
| `findSchema` `followRefs`                                                                           | `follow: ['ref']`                                |
| `collect`, `collectSync`                                                                            | `ast.node.collect`                               |
| `extractStringsFromNodes`                                                                           | `ast.node.getText`                               |
| `nodeKinds`                                                                                         | `ast.node.kinds`                                 |
| `transform`                                                                                         | `ast.node.transform`                             |
| `isHttpOperationNode`                                                                               | `ast.http.isOperation`                           |
| `GenericOperationNode`, `createOperation` without `method` and `path`                               | `HttpOperationNode`, `createOperation` with both |
| `compareEnforce`                                                                                    | `ast.macro.compareOrder`                         |
| `applyMacros`                                                                                       | `ast.macro.apply`                                |
| `createPrinter`                                                                                     | `definePrinter` from `kubb/kit`                  |
| `defineMacro`                                                                                       | The `@kubb/kit` export                           |
| `ImportNode`, `ExportNode` `name`                                                                   | `names`                                          |
| `ImportNode`, `ExportNode` (per name), `SourceNode` `isTypeOnly`                                    | `space: 'type'`                                  |
| `ImportNode` `isNameSpace`, `ExportNode` `asAlias`                                                  | `{ name: '*', alias }` in `names`                |
| `SourceNode` `isExportable`, `isIndexable`                                                          | `export`                                         |
| `SourceNode` `inline`                                                                               | `inline` on the file                             |
| `ObjectSchemaNode` `minProperties`, `maxProperties`                                                 | `min`, `max`                                     |
| `NumberSchemaNode` `exclusiveMinimum`, `exclusiveMaximum`                                           | `exclusive.min`, `exclusive.max`                 |

In v6 every operation has a `method` and a `path`, so a template can read them without the `ast.http.isOperation` check. Keep that check in v5.

## Other packages {#other-packages}

| Package              | Deprecated                                                | Use instead                                                                            |
| -------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `@kubb/renderer-jsx` | `jsxRenderer`, `JsxRenderer` type                         | `renderJsx(element)`, which returns the files                                          |
| `@kubb/renderer-jsx` | `File.Source`                                             | `Code`, `Raw`, or a JavaScript component                                               |
| `@kubb/renderer-jsx` | `inline` on `Const`, `Type`, `Function`, `Function.Arrow` | `inline` on the `File`                                                                 |
| `@kubb/renderer-jsx` | `Jsx`                                                     | The same string in `Function` or `Raw`, without `Jsx`                                  |
| `@kubb/ast`          | `JsxNode`, `createJsx`                                    | `TextNode`, `createText`                                                               |
| `@kubb/renderer-jsx` | `JSDoc` type                                              | `JSDocNode` from `@kubb/ast`                                                           |
| `@kubb/adapter-oas`  | `AdapterOasResolvedOptions` type                          | `AdapterOas['resolvedOptions']`                                                        |
| `@kubb/kit`          | `TsNode` passed to `print` (warns `KUBB_PRINT_TS_NODE`)   | Printed strings                                                                        |
| `unplugin-kubb`      | `Options` type                                            | `UnpluginKubbOptions`                                                                  |
| `unplugin-kubb`      | `unplugin-kubb/vite` and the other bundler imports        | The same import from `kubb`, such as [`kubb/vite`](/docs/5.x/integrations/build-tools) |
| `unplugin-kubb`      | `applyDefaults`                                           | `defineConfig` from `kubb/config`                                                      |
| Every plugin         | A list in the `resolver` option                           | `Resolver.merge(ownResolver, ...list)`, with the plugin's own resolver first           |
