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

Kubb v6 removes these APIs. They still work in v5, except the resolver, macro and generator functions in `@kubb/core`, which throw [`KUBB_MOVED_TO_KIT`](/docs/5.x/reference/diagnostics#kubb-moved-to-kit).

## @kubb/core {#kubb-core}

| Deprecated                                                                                           | Use instead                                                                  |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `definePlugin`                                                                                       | `defineExtension` with `kind: 'plugin'`                                      |
| `createAdapter`, `defineParser`, also from `kubb/kit`                                                | `defineExtension` with `kind` `'adapter'` or `'parser'`                      |
| `build` of an adapter                                                                                | `match` and `parse` on the definition                                        |
| `build` of a parser, with `extNames`                                                                 | `match`, `parse` and `print` on the definition                               |
| `setResolver`, `setMacros`, `addMacro`, `createResolver`, `defineResolver`, `toFilePath`, `Resolver` | The `kubb/kit` exports                                                       |
| Options returned from an extension's `setup`                                                         | `setOptions(options)` in `setup`                                             |
| `assertPluginOption`                                                                                 | The `kubb/kit` export                                                        |
| `defineGenerator`, `addGenerator`                                                                    | `defineTemplate` and `addTemplate` from `kubb/kit`                           |
| `BuildOutput.driver`                                                                                 | `files`, `input`, `storage`, `kubb.config`                                   |
| `ctx.driver`                                                                                         | `schemas`, `getPlugin`, `memo`                                               |
| `driver.getResolver(name)`                                                                           | `ctx.getResolver(name)`, or `getResolver` from `kubb/kit`                    |
| `driver.inputNode`                                                                                   | `driver.input.node`                                                          |
| `adapter.document`, `adapter.sources` (last `parse()`)                                               | The `parse()` result, or a plugin's setup context for `document`             |
| `Parser.inline` as an `InlineLanguage` object                                                        | `Parser.inline` as `(files) => InlineResult`                                 |
| `createStorage`, also from `kubb/kit`                                                                | `defineStorage`                                                              |
| `createRenderer`, also from `kubb/kit`                                                               | `defineRenderer` from `@kubb/core`, or the factory itself                    |
| `AdapterFactoryOptions`                                                                              | `AdapterType`                                                                |
| `KubbDriver`                                                                                         | `Driver`                                                                     |
| `CreateKubbOptions`, also from `kubb`                                                                | `KubbOptions`                                                                |
| `Exclude`, `Include`                                                                                 | `Filter`                                                                     |
| `runHook`, `HookResult`, `RunHookOptions`                                                            | `runCommand`, `CommandResult`, `RunCommandOptions`                           |
| `KubbHookStartContext`, `KubbHookLineContext`, `KubbHookEndContext`                                  | `KubbCommandStartContext`, `KubbCommandLineContext`, `KubbCommandEndContext` |

The deprecated `kubb:hooks:start`, `kubb:hook:start`, `kubb:hook:line`, `kubb:hook:end`, and `kubb:hooks:end` events are removed. Listen to `kubb:commands:start`, `kubb:command:start`, `kubb:command:line`, `kubb:command:end`, and `kubb:commands:end`, which carry the same payloads.

## @kubb/kit {#kubb-kit}

| Deprecated                     | Use instead                             |
| ------------------------------ | --------------------------------------- |
| `createPrinter`                | `definePrinter`                         |
| `definePlugin`                 | `defineExtension` with `kind: 'plugin'` |
| `defineGenerator`, `Generator` | `defineTemplate`, `Template`            |
| `addGenerator`                 | `defineTemplate` and `addTemplate`      |
| `GeneratorContext`             | `TemplateContext`                       |
| `setMacros`                    | `addMacro(...macros)`                   |
| `macroSimplifyUnion`           | `macroDedupeUnion`                      |
| `camelCase`, `pascalCase`      | `casing.camel`, `casing.pascal`         |
| `extractRefName`               | `ast.ref.getName`                       |
| `syncSchemaRef`                | `ast.ref.mergeSchema`                   |
| `isStringType`                 | `ast.schema.is(node, 'string')`         |

v6 types a template's `ctx.printer` as possibly `undefined`, as at runtime without a printer, so check it first.

## @kubb/ast {#kubb-ast}

| Deprecated                                                            | Use instead                                       |
| --------------------------------------------------------------------- | ------------------------------------------------- |
| `isBareRef`                                                           | `ast.ref.isAlias`                                 |
| `mergeRefWithSchema`                                                  | `ast.ref.mergeSchema`                             |
| `refName`, `resolveRefName`                                           | `ast.ref.getName`                                 |
| `resolveRef`                                                          | `ast.ref.getSchema`                               |
| `RefSchemaNode` `schema` (read)                                       | `ast.ref.getTarget`                               |
| `collectImportedRefNames`                                             | `ast.graph.getImportedNames`                      |
| `collectSchemaRefs`                                                   | `ast.graph.getRefNames`                           |
| `collectUsedSchemaNames`                                              | `ast.graph.getUsedNames`                          |
| `findCircularSchemas`                                                 | `ast.graph.getCircularNames`                      |
| `getSchemaLiteralValues`                                              | `ast.schema.getLiterals`                          |
| `inferDiscriminatorPropertyName`                                      | `ast.schema.inferDiscriminator`                   |
| `resolveSchemaProperties`                                             | `ast.schema.findProperties`                       |
| `optionality`                                                         | `ast.schema.applyOptionality`                     |
| `schemaTypes`                                                         | `ast.schema.types`                                |
| `findSchema`                                                          | `ast.schema.find`                                 |
| `narrowSchema`                                                        | `ast.schema.narrow`                               |
| `ast.schema.isString`                                                 | `ast.schema.is(node, 'string')`                   |
| `findSchema` `followRefs`                                             | `follow: ['ref']`                                 |
| `collect`, `collectSync`                                              | `ast.node.collect`                                |
| `extractStringsFromNodes`                                             | `ast.node.getText`                                |
| `nodeKinds`                                                           | `ast.node.kinds`                                  |
| `transform`                                                           | `ast.node.transform`                              |
| `isHttpOperationNode`                                                 | `ast.http.isOperation`                            |
| `GenericOperationNode`, `createOperation` without `method` and `path` | `HttpOperationNode`, `createOperation` with both  |
| `compareEnforce`                                                      | `ast.macro.compareOrder`                          |
| `applyMacros`                                                         | `ast.macro.apply`                                 |
| `createPrinter`                                                       | `definePrinter` from `kubb/kit`                   |
| `defineMacro`                                                         | The `@kubb/kit` export                            |
| `inlineFiles`, `ast.file.inline`, `InlineLanguage`                    | The `Parser.inline(files)` hook, as in `parserTs` |
| `ImportNode`, `ExportNode` `name`                                     | `names`                                           |
| `ImportNode`, `ExportNode` (per name), `SourceNode` `isTypeOnly`      | `space: 'type'`                                   |
| `ImportNode` `isNameSpace`, `ExportNode` `asAlias`                    | `{ name: '*', alias }` in `names`                 |
| `SourceNode` `isExportable`, `isIndexable`                            | `export`                                          |
| `SourceNode` `inline`                                                 | `inline` on the file                              |
| `ObjectSchemaNode` `minProperties`, `maxProperties`                   | `min`, `max`                                      |
| `NumberSchemaNode` `exclusiveMinimum`, `exclusiveMaximum`             | `exclusive.min`, `exclusive.max`                  |

In v6 every operation has a `method` and a `path`, so a template can read them without the `ast.http.isOperation` check. Keep that check in v5.

## Other packages {#other-packages}

| Package              | Deprecated                                                | Use instead                              |
| -------------------- | --------------------------------------------------------- | ---------------------------------------- |
| `@kubb/renderer-jsx` | `File.Source`                                             | `Code`, `Raw`, or a JavaScript component |
| `@kubb/renderer-jsx` | `inline` on `Const`, `Type`, `Function`, `Function.Arrow` | `inline` on the `File`                   |
| `@kubb/renderer-jsx` | `JSDoc` type                                              | `JSDocNode` from `@kubb/ast`             |
| `@kubb/adapter-oas`  | `AdapterOasResolvedOptions` type                          | `AdapterOas['resolvedOptions']`          |
| `@kubb/parser-ts`    | `TsNode` passed to `print` (warns `KUBB_PRINT_TS_NODE`)   | Printed strings                          |
| `unplugin-kubb`      | `Options` type                                            | `UnpluginKubbOptions`                    |
