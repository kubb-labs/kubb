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

Kubb v6 removes these APIs, which still work in v5.

## @kubb/core {#kubb-core}

| Deprecated                                                                                                                                                    | Use instead                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `definePlugin`, `defineParser`, `createAdapter`                                                                                                               | `defineExtension` with `kind` `'plugin'`, `'parser'`, or `'adapter'`                                      |
| `addGenerator`, `setResolver`, `setMacros`, `addMacro`, `createResolver`, `defineResolver`, `defineGenerator`, `toFilePath`, `Resolver`, `assertPluginOption` | The `kubb/kit` exports                                                                                    |
| `BuildOutput.driver`                                                                                                                                          | `files`, `input`, `storage`, `kubb.config`                                                                |
| `ctx.driver`                                                                                                                                                  | `schemas`, `getPlugin`, `memo`                                                                            |
| `driver.getResolver(name)`                                                                                                                                    | `ctx.getResolver(name)`, or `getResolver` from `kubb/kit`                                                 |
| `driver.inputNode`                                                                                                                                            | `driver.input.node`                                                                                       |
| `adapter.document`, `adapter.sources` (last `parse()`)                                                                                                        | `document`, `sources` on each `adapter.parse()` result                                                    |
| `Parser.inline` as an `InlineLanguage` object                                                                                                                 | `Parser.inline` as `(files) => InlineResult`                                                              |
| `KubbDriver`                                                                                                                                                  | `Driver`                                                                                                  |
| `CreateKubbOptions`, also from `kubb`                                                                                                                         | `KubbOptions`                                                                                             |
| `Exclude`, `Include`                                                                                                                                          | `Filter`                                                                                                  |
| `runHook`, `HookResult`, `RunHookOptions`                                                                                                                     | `runCommand`, `CommandResult`, `RunCommandOptions`                                                        |
| `KubbHookStartContext`, `KubbHookLineContext`, `KubbHookEndContext`                                                                                           | `KubbCommandStartContext`, `KubbCommandLineContext`, `KubbCommandEndContext`                              |
| `kubb:hooks:start`, `kubb:hook:start`, `kubb:hook:line`, `kubb:hook:end`, `kubb:hooks:end` events (still fire)                                                | `kubb:commands:start`, `kubb:command:start`, `kubb:command:line`, `kubb:command:end`, `kubb:commands:end` |
| `useKubb()`, `tryUseKubb()`                                                                                                                                   | The `ctx` argument                                                                                        |
| `useConfig()`                                                                                                                                                 | `ctx.config`                                                                                              |
| `useOptions()`                                                                                                                                                | `ctx.options`                                                                                             |
| `setOptions(options)`                                                                                                                                         | `ctx.setOptions(options)`                                                                                 |
| `injectFile(file)`                                                                                                                                            | `ctx.injectFile(file)`                                                                                    |
| `requirePlugin(name)`                                                                                                                                         | `ctx.requirePlugin(name)`                                                                                 |
| Calling the build memo, `ctx.memo(key, compute)` or `memo(key, compute)`                                                                                      | `ctx.memo.compute(key, compute)`, `memo.compute(key, compute)`                                            |
| `this` as the context in plugin `setup`, `kubb:plugin:setup`, and `kubb:plugin:visit:*`                                                                       | The `ctx` argument. v6 stops binding `this`                                                               |

## @kubb/kit {#kubb-kit}

| Deprecated                                                                    | Use instead                                                             |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `definePlugin`                                                                | `defineExtension` with `kind: 'plugin'`                                 |
| `defineGenerator`, `Generator`                                                | `defineTemplate`, `Template`                                            |
| `addGenerator`                                                                | `defineTemplate` and `ctx.addTemplate`                                  |
| `GeneratorContext`                                                            | `TemplateContext`                                                       |
| `setMacros`                                                                   | `ctx.addMacro(...macros)`                                               |
| `macroSimplifyUnion`                                                          | `macroDedupeUnion`                                                      |
| `camelCase`, `pascalCase`                                                     | `casing.camel`, `casing.pascal`                                         |
| `extractRefName`                                                              | `ast.ref.getName`                                                       |
| `syncSchemaRef`                                                               | `ast.ref.mergeSchema`                                                   |
| `isStringType`                                                                | `ast.schema.is(node, 'string')`                                         |
| `addTemplate`, `setResolver`, `addMacro`, `setPrinter`, `provide` composables | The same method on the setup `ctx`, such as `ctx.addTemplate(template)` |
| `from(source)`                                                                | `ctx.from(source)` in a template                                        |
| `file(node)`                                                                  | `ctx.file(node)` in a template                                          |
| `useFileContext()`                                                            | The `ctx` argument of the template or printer factory                   |
| `getResolver(name)` with one argument                                         | `ctx.getResolver(name)`, or `getResolver(name, ctx.memo)`               |
| `this` as the context in template `render` and generator methods              | The `ctx` argument. v6 stops binding `this`                             |

v6 types a template's `ctx.printer` as possibly `undefined`, as at runtime without a printer, so check it first.

The `memo` composable, `getResolver(name, memo)`, and `withContext` stay. Printer handlers from `createPrinter` and resolver methods keep `this`.

## @kubb/ast {#kubb-ast}

| Deprecated                                                       | Use instead                                                                 |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `isBareRef`                                                      | `ast.ref.isAlias`                                                           |
| `mergeRefWithSchema`                                             | `ast.ref.mergeSchema`                                                       |
| `refName`, `resolveRefName`                                      | `ast.ref.getName`                                                           |
| `resolveRef`                                                     | `ast.ref.getSchema`                                                         |
| `collectImportedRefNames`                                        | `ast.graph.getImportedNames`                                                |
| `collectSchemaRefs`                                              | `ast.graph.getRefNames`                                                     |
| `collectUsedSchemaNames`                                         | `ast.graph.getUsedNames`                                                    |
| `findCircularSchemas`                                            | `ast.graph.getCircularNames`                                                |
| `getSchemaLiteralValues`                                         | `ast.schema.getLiterals`                                                    |
| `inferDiscriminatorPropertyName`                                 | `ast.schema.inferDiscriminator`                                             |
| `resolveSchemaProperties`                                        | `ast.schema.findProperties`                                                 |
| `optionality`                                                    | `ast.schema.applyOptionality`                                               |
| `schemaTypes`                                                    | `ast.schema.types`                                                          |
| `findSchema`                                                     | `ast.schema.find`                                                           |
| `narrowSchema`                                                   | `ast.schema.narrow`                                                         |
| `ast.schema.isString`                                            | `ast.schema.is(node, 'string')`                                             |
| `findSchema` `followRefs`                                        | `follow: ['ref']`                                                           |
| `collect`, `collectSync`                                         | `ast.node.collect`                                                          |
| `extractStringsFromNodes`                                        | `ast.node.getText`                                                          |
| `nodeKinds`                                                      | `ast.node.kinds`                                                            |
| `transform`                                                      | `ast.node.transform`                                                        |
| `isHttpOperationNode`                                            | `ast.http.isOperation`                                                      |
| `compareEnforce`                                                 | `ast.macro.compareOrder`                                                    |
| `applyMacros`                                                    | `ast.macro.apply`                                                           |
| `createPrinter`, `defineMacro`                                   | The `@kubb/kit` exports                                                     |
| `inlineFiles`, `ast.file.inline`, `InlineLanguage`               | The `Parser.inline(files)` hook, as in `parserTs`                           |
| `ImportNode`, `ExportNode` `name`                                | `names`                                                                     |
| `ImportNode`, `ExportNode` (per name), `SourceNode` `isTypeOnly` | `space: 'type'`                                                             |
| `ImportNode` `isNameSpace`, `ExportNode` `asAlias`               | `{ name: '*', alias }` in `names`                                           |
| `SourceNode` `isExportable`, `isIndexable`                       | `export`                                                                    |
| `SourceNode` `inline`                                            | `inline` on the file                                                        |
| `ObjectSchemaNode` `minProperties`, `maxProperties`              | `min`, `max`                                                                |
| `NumberSchemaNode` `exclusiveMinimum`, `exclusiveMaximum`        | `exclusive.min`, `exclusive.max`                                            |
| `this` as the context in macro callbacks                         | The `ctx` argument, the callback's second argument. v6 stops binding `this` |

## Other packages {#other-packages}

| Package              | Deprecated                                                | Use instead                              |
| -------------------- | --------------------------------------------------------- | ---------------------------------------- |
| `@kubb/renderer-jsx` | `File.Source`                                             | `Code`, `Raw`, or a JavaScript component |
| `@kubb/renderer-jsx` | `inline` on `Const`, `Type`, `Function`, `Function.Arrow` | `inline` on the `File`                   |
| `@kubb/renderer-jsx` | `JSDoc` type                                              | `JSDocNode` from `@kubb/ast`             |
| `@kubb/parser-ts`    | `TsNode` passed to `print` (warns `KUBB_PRINT_TS_NODE`)   | Printed strings                          |
| `unplugin-kubb`      | `Options` type                                            | `UnpluginKubbOptions`                    |
