---
layout: doc
title: Kit API - Build Kubb plugins, adapters, and parsers
description: 'The kubb/kit reference for extension authors: extensions, templates, resolvers, AST, renderer, storage, engine, hooks, and the casing helpers.'
outline:
  - 2
  - 3
order: 4
navigation:
  title: Kit
  icon: i-iconoir-tools
---

# Kit API

`kubb/kit` ships with `kubb` and holds the APIs for writing extensions and storage backends. Import `createKubb` from `kubb`, `jsxRenderer` from `kubb/jsx`, and everything else from `kubb/kit`.

## Parts of the kit

An adapter reads the spec into the AST, templates turn it into files, a resolver names them, parsers print them, and storage writes them.

| Part                                                     | Entry points                                                                |
| -------------------------------------------------------- | --------------------------------------------------------------------------- |
| [Plugins](/docs/5.x/reference/kit/plugins)               | `defineExtension({ kind: 'plugin' })`, `ctx.addTemplate`, `ctx.setResolver` |
| [Adapters](/docs/5.x/reference/kit/adapters)             | `defineExtension({ kind: 'adapter' })`                                      |
| [Parsers](/docs/5.x/reference/kit/parsers)               | `defineExtension({ kind: 'parser' })`                                       |
| [Templates](/docs/5.x/reference/kit/templates)           | `defineTemplate`                                                            |
| [Resolvers](/docs/5.x/reference/kit/resolvers)           | `createResolver`, `Resolver`                                                |
| [AST](/docs/5.x/reference/kit/ast)                       | `ast`, `createPrinter`, `defineMacro`                                       |
| [JSX renderer](/docs/5.x/reference/jsx)                  | `jsxRenderer`, `createRenderer`                                             |
| [Storage](/docs/5.x/reference/kit/storage)               | `createStorage`, `fsStorage`, `memoryStorage`                               |
| [Engine](/docs/5.x/reference/kit/engine)                 | `createKubb`, `Diagnostics`                                                 |
| [Lifecycle hooks](/docs/5.x/reference/kit/hooks)         | `KubbHooks`, `Hookable`                                                     |
| [Context](/docs/5.x/reference/kit/context)               | `ctx`, `withContext`, composables                                           |
| [Extension manifest](/docs/5.x/reference/kit/manifest)   | `kubb-extension.json`, `isExtensionManifest`                                |
| [Extension docs](/docs/5.x/reference/kit/extension-docs) | `docs/` folder                                                              |

## Casing {#casing}

`casing` turns spec names into identifiers and file names. Every helper but `capitalize` takes `{ prefix, suffix }`, added before casing: `casing.camel('tag', { prefix: 'create' })` is `'createTag'`.

| Helper                  | Input             | Output          |
| ----------------------- | ----------------- | --------------- |
| `casing.camel`          | `'get pet-by id'` | `'getPetById'`  |
| `casing.pascal`         | `'get pet-by id'` | `'GetPetById'`  |
| `casing.snake`          | `'helloWorld'`    | `'hello_world'` |
| `casing.screamingSnake` | `'helloWorld'`    | `'HELLO_WORLD'` |
| `casing.capitalize`     | `'getPetById'`    | `'GetPetById'`  |

## Text {#text}

`text` escapes and formats strings, so a quote or line break in a spec name cannot break the output.

| Helper                        | Returns                                                               |
| ----------------------------- | --------------------------------------------------------------------- |
| `text.quote(value)`           | A single-quoted, escaped literal, or `''` for `null` and `undefined`. |
| `text.indent({ text, unit })` | Each non-empty line indented by `unit`, two spaces by default.        |
| `text.dedent(text)`           | `text` without common leading whitespace and surrounding blank lines. |
| `text.unquote(text)`          | `text` without one matching pair of `"`, `'`, or `` ` `` around it.   |

## Unique names {#renamer}

`createRenamer()` hands out names that do not clash in one scope, adding 2, 3, and so on to a taken name.

| Method                             | What it does                                                            |
| ---------------------------------- | ----------------------------------------------------------------------- |
| `reserve({ name })`                | Keeps `name` from being assigned, such as a global.                     |
| `bind({ name, owner })`            | Gives `name` to `owner` as it is, such as an import.                    |
| `assign({ name, owner?, emits? })` | The first free name from `name`. An `owner` may retake a name it holds. |

`emits` returns every name one candidate claims, such as an enum value and its type. All must be free.

```typescript [renamer.ts]
import { createRenamer } from 'kubb/kit'

const renamer = createRenamer()
renamer.reserve({ name: 'Response' })
renamer.assign({ name: 'Response' }) // 'Response2'
renamer.assign({ name: 'Status', emits: (name) => [name, `${name}Key`] })
```
