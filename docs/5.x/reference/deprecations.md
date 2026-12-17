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

| Deprecated                                                                                                                                                    | Use instead                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `definePlugin`, `defineParser`, `createAdapter`                                                                                                               | `defineExtension` with `kind` `'plugin'`, `'parser'`, or `'adapter'`         |
| `addGenerator`, `setResolver`, `setMacros`, `addMacro`, `createResolver`, `defineResolver`, `defineGenerator`, `toFilePath`, `Resolver`, `assertPluginOption` | The `kubb/kit` exports                                                       |
| `BuildOutput.driver`                                                                                                                                          | `files`, `input`, `storage`, `kubb.config`                                   |
| `ctx.driver`                                                                                                                                                  | `schemas`, `getPlugin`, `memo`                                               |
| `driver.getResolver(name)`                                                                                                                                    | `ctx.getResolver(name)`, or `getResolver` from `kubb/kit`                    |
| `driver.inputNode`                                                                                                                                            | `driver.input.node`                                                          |
| `adapter.document`, `adapter.sources` (last `parse()`)                                                                                                        | `document`, `sources` on each `adapter.parse()` result                       |
| `Parser.inline` as an `InlineLanguage` object                                                                                                                 | `Parser.inline` as `(files) => InlineResult`                                 |
| `KubbDriver`                                                                                                                                                  | `Driver`                                                                     |
| `CreateKubbOptions`, also from `kubb`                                                                                                                         | `KubbOptions`                                                                |
| `Exclude`, `Include`                                                                                                                                          | `Filter`                                                                     |
| `runHook`, `HookResult`, `RunHookOptions`                                                                                                                     | `runCommand`, `CommandResult`, `RunCommandOptions`                           |
| `KubbHookStartContext`, `KubbHookLineContext`, `KubbHookEndContext`                                                                                           | `KubbCommandStartContext`, `KubbCommandLineContext`, `KubbCommandEndContext` |

The deprecated `kubb:hooks:start`, `kubb:hook:start`, `kubb:hook:line`, `kubb:hook:end`, and `kubb:hooks:end` events are removed. Listen to `kubb:commands:start`, `kubb:command:start`, `kubb:command:line`, `kubb:command:end`, and `kubb:commands:end`, which carry the same payloads.

## @kubb/kit {#kubb-kit}

| Deprecated                     | Use instead                             |
| ------------------------------ | --------------------------------------- |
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

| Deprecated                                                       | Use instead                                       |
| ---------------------------------------------------------------- | ------------------------------------------------- |
| `isBareRef`                                                      | `ast.ref.isAlias`                                 |
| `mergeRefWithSchema`                                             | `ast.ref.mergeSchema`                             |
| `refName`, `resolveRefName`                                      | `ast.ref.getName`                                 |
| `resolveRef`                                                     | `ast.ref.getSchema`                               |
| `collectImportedRefNames`                                        | `ast.graph.getImportedNames`                      |
| `collectSchemaRefs`                                              | `ast.graph.getRefNames`                           |
| `collectUsedSchemaNames`                                         | `ast.graph.getUsedNames`                          |
| `findCircularSchemas`                                            | `ast.graph.getCircularNames`                      |
| `getSchemaLiteralValues`                                         | `ast.schema.getLiterals`                          |
| `inferDiscriminatorPropertyName`                                 | `ast.schema.inferDiscriminator`                   |
| `resolveSchemaProperties`                                        | `ast.schema.findProperties`                       |
| `optionality`                                                    | `ast.schema.applyOptionality`                     |
| `schemaTypes`                                                    | `ast.schema.types`                                |
| `findSchema`                                                     | `ast.schema.find`                                 |
| `narrowSchema`                                                   | `ast.schema.narrow`                               |
| `ast.schema.isString`                                            | `ast.schema.is(node, 'string')`                   |
| `findSchema` `followRefs`                                        | `follow: ['ref']`                                 |
| `collect`, `collectSync`                                         | `ast.node.collect`                                |
| `extractStringsFromNodes`                                        | `ast.node.getText`                                |
| `nodeKinds`                                                      | `ast.node.kinds`                                  |
| `transform`                                                      | `ast.node.transform`                              |
| `isHttpOperationNode`                                            | `ast.http.isOperation`                            |
| `compareEnforce`                                                 | `ast.macro.compareOrder`                          |
| `applyMacros`                                                    | `ast.macro.apply`                                 |
| `createPrinter`, `defineMacro`                                   | The `@kubb/kit` exports                           |
| `inlineFiles`, `ast.file.inline`, `InlineLanguage`               | The `Parser.inline(files)` hook, as in `parserTs` |
| `ImportNode`, `ExportNode` `name`                                | `names`                                           |
| `ImportNode`, `ExportNode` (per name), `SourceNode` `isTypeOnly` | `space: 'type'`                                   |
| `ImportNode` `isNameSpace`, `ExportNode` `asAlias`               | `{ name: '*', alias }` in `names`                 |
| `SourceNode` `isExportable`, `isIndexable`                       | `export`                                          |
| `SourceNode` `inline`                                            | `inline` on the file                              |
| `ObjectSchemaNode` `minProperties`, `maxProperties`              | `min`, `max`                                      |
| `NumberSchemaNode` `exclusiveMinimum`, `exclusiveMaximum`        | `exclusive.min`, `exclusive.max`                  |

## Other packages {#other-packages}

| Package              | Deprecated                                                | Use instead                              |
| -------------------- | --------------------------------------------------------- | ---------------------------------------- |
| `@kubb/renderer-jsx` | `File.Source`                                             | `Code`, `Raw`, or a JavaScript component |
| `@kubb/renderer-jsx` | `inline` on `Const`, `Type`, `Function`, `Function.Arrow` | `inline` on the `File`                   |
| `@kubb/renderer-jsx` | `JSDoc` type                                              | `JSDocNode` from `@kubb/ast`             |
| `@kubb/parser-ts`    | `TsNode` passed to `print` (warns `KUBB_PRINT_TS_NODE`)   | Printed strings                          |
| `unplugin-kubb`      | `Options` type                                            | `UnpluginKubbOptions`                    |

### Run events in `@kubb/studio/protocol` {#run-events}

A runner's older event names are deprecated. `createTimeline` still reads them, and `upgradeEvent` turns one into its newer form. `generationEventTypes` lists the older and the newer names, and `currentGenerationEventTypes` lists the newer names alone.

A newer event carries its payload as one object in `data`. An older event carries it as a list with one item, which is how `upgradeEvent` tells the two apart.

| Deprecated event                                                                                 | Use instead                                              |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| `kubb:generation:start`                                                                          | `kubb:start`                                             |
| `kubb:build:start`                                                                               | `kubb:step:end` with `step: 'parse'`                     |
| `kubb:build:end`                                                                                 | `kubb:step:end` with `step: 'plugins'`                   |
| `kubb:files:processing:start`, `kubb:format:start`, `kubb:lint:start`, `kubb:commands:start`     | `kubb:step:start` with the `step`                        |
| `kubb:files:processing:update`                                                                   | `kubb:step:progress` with `step: 'files'`                |
| `kubb:files:processing:end`, `kubb:format:end`, `kubb:lint:end`, `kubb:commands:end`             | `kubb:step:end` with the `step`                          |
| `kubb:plugin:start`, `kubb:command:start`                                                        | `kubb:action:start`                                      |
| `kubb:command:line`                                                                              | `kubb:action:line`                                       |
| `kubb:plugin:end`, `kubb:command:end`                                                            | `kubb:action:end`                                        |
| `kubb:info`, `kubb:success`, `kubb:warn`, `kubb:error`                                           | `kubb:message` with a `level`                            |
| `kubb:generation:summary`                                                                        | `kubb:result`                                            |
| `kubb:generation:end`, `kubb:lifecycle:start`, `kubb:lifecycle:end`                              | Nothing. `kubb:result` ends the run.                     |
| `serializer.serialize({ type, args })`                                                           | `serializer.toEvent({ type, args })`                     |
| `GenerationHookPayloads`, such as `GenerationHookPayloads['kubb:info'][0]`                       | `GenerationEventPayloads['kubb:message']`                |
| `DeprecatedGenerationEvent`, the version 1 envelope                                              | `GenerationEvent`, the version 2 envelope                |

The Kubb hooks a plugin or logger listens to, such as `kubb:format:start`, keep their names. Only the events a runner sends to Kubb Studio change.
