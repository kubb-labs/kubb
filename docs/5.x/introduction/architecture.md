---
layout: doc
title: Kubb architecture - Adapters, AST, plugins, and parsers
description: Follow an API spec through Kubb's pipeline, from adapter to AST, plugins, parsers, and storage, and see which extension point changes each stage.
outline:
  - 2
  - 3
order: 3
navigation:
  title: Architecture
  icon: i-iconoir-cube
---

# Architecture

Kubb runs your spec through one pipeline, and you can replace or extend each stage.

::architecture-pipeline
::

| Stage                | Job                                        | Output                     |
| -------------------- | ------------------------------------------ | -------------------------- |
| [Adapter](#adapters) | Reads the spec and resolves references     | An `InputNode`             |
| [AST](#ast)          | Describes schemas and operations neutrally | Schema and operation nodes |
| [Plugins](#plugins)  | Run templates that pick files to emit      | `FileNode`s                |
| [Parsers](#parsers)  | Print each file's nodes                    | Source code                |
| [Storage](#storage)  | Writes the files                           | Files on disk or in memory |

For `GET /pet/{petId}`, `plugin-ts` emits the `Pet` type and `plugin-axios` a `getPetById` function that imports it, as [Generate your first client](/docs/5.x/tutorials/quickstart) shows.

## Adapters {#adapters}

An adapter handles format specifics: references, nullability, discriminators, and formats. The default is the [OpenAPI adapter](/extensions/kubb-labs/adapter-oas), and a [custom adapter](/docs/5.x/reference/kit/adapters) maps another format to the same AST.

::flow-diagram{preset="adapter"}
::

## AST {#ast}

Plugins share the adapter's AST, so none resolves references itself. An `InputNode` holds the schemas and the operations, whose parameters, bodies, and responses link to schema nodes.

::ast-tree
::

Every node has a `kind`, and schema nodes also have a `type`. See [AST and node builders](/docs/5.x/reference/kit/ast).

## Plugins {#plugins}

Each plugin owns one output. [`defineExtension({ kind: 'plugin' })`](/docs/5.x/reference/kit/plugins) returns the factory you call in `kubb.config.ts`, and its `setup` registers templates, a resolver, and macros through its `ctx` argument.

::plugin-anatomy
::

### Templates {#templates}

A template turns AST nodes of one kind into files. `render` gets each node and the template context as `ctx`, and returns JSX for a [renderer](#renderers), or `FileNode`s. A `FileNode` is the output every renderer produces, so a template that returns one does not depend on JSX. See [Templates](/docs/5.x/reference/kit/templates).

| `kind`       | `render` runs                                          |
| ------------ | ------------------------------------------------------ |
| `Schema`     | Once per schema node                                   |
| `Operation`  | Once per operation node                                |
| `Operations` | Once per plugin, with every operation its filters keep |

### Resolvers {#resolvers}

A resolver decides identifiers, file names, and paths. Dependent plugins read it, so renamed types still import correctly. See [Resolvers](/docs/5.x/how-to/customize#resolvers).

### Macros and printers {#macros}

A macro rewrites AST nodes before one plugin's templates see them. A printer turns a schema node into code for one target, such as a Zod expression. See [Macros](/docs/5.x/how-to/customize#macros) and [Printers](/docs/5.x/how-to/customize#printers).

### Renderers {#renderers}

A renderer turns a template's elements into `FileNode`s. The default `jsxRenderer` from `kubb/jsx` renders JSX without React. Pass another with `ctx.addTemplate(template, { renderer })` in `setup`. See [JSX renderer](/docs/5.x/reference/jsx#renderers).

### Lifecycle {#lifecycle}

::lifecycle-timeline
::

1. The adapter parses the spec.
2. Each plugin's `setup` and `kubb:plugin:setup` run once, in [plugin order](#dependencies).
3. Kubb walks the AST once, schemas first, passing each node through every plugin's macros and `include`, `exclude`, and `override` filters.
4. Each plugin's `Operations` templates run, then `kubb:plugin:end` fires.
5. After `kubb:plugins:end`, parsers and storage write all files.
6. Format, lint, and `postGenerate` run when configured.

[Lifecycle hooks](/docs/5.x/reference/kit/hooks) lists every hook.

### Dependencies and ordering {#dependencies}

Kubb sorts plugins by `enforce` (`pre`, normal, `post`), then places each after its [dependencies](/docs/5.x/reference/kit/extensions#dependencies), which win over `enforce`. Ties keep their `plugins` order, and a cycle fails the build. `plugin-ts` runs before `plugin-axios`, which depends on it. `defineConfig` adds `plugin-barrel` with `enforce: 'post'`, so it runs last and sees every emitted file.

## Parsers {#parsers}

Each `FileNode` goes to the parser that claims its extension. Without a `parsers` option, `defineConfig` adds `parserTs` (`.ts`, `.js`), `parserTsx` (`.tsx`, `.jsx`), and `parserMd` (`.md`, `.markdown`). The TypeScript parser prints a file's banner, imports, and source nodes. See [Parsers](/docs/5.x/reference/kit/parsers).

::flow-diagram{preset="parsers"}
::

## Storage {#storage}

Storage decides where files go and skips unchanged files.

| Driver            | Writes to                                                                                           |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `fsStorage()`     | Disk. The default.                                                                                  |
| `memoryStorage()` | A `Map` in memory, for tests                                                                        |
| Your own          | Any backend implementing the [Storage interface](/docs/5.x/reference/kit/storage#storage-interface) |

## Choose an extension {#choose-an-extension}

Use an existing [plugin](/extensions/kind/plugins) when one fits. Otherwise, build one with `kubb/kit`, which ships with `kubb`.

| Extension | Example                          | Start with                                              |
| --------- | -------------------------------- | ------------------------------------------------------- |
| Adapter   | Read a format other than OpenAPI | [Adapters](/docs/5.x/reference/kit/adapters)            |
| Plugin    | Generate a new kind of file      | [Create a plugin](/docs/5.x/tutorials/creating-plugins) |
| Macro     | Tag untagged operations          | [Macros](/docs/5.x/how-to/customize#macros)             |
| Printer   | Print `date` schemas as `Date`   | [Printers](/docs/5.x/how-to/customize#printers)         |
| Resolver  | Move model files into a folder   | [Resolvers](/docs/5.x/how-to/customize#resolvers)       |
| Parser    | Emit a new file type             | [Parsers](/docs/5.x/reference/kit/parsers)              |
| Storage   | Write to a remote store          | [Storage](/docs/5.x/reference/kit/storage)              |
