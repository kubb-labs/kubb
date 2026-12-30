---
layout: doc
title: Kubb architecture - Adapters, AST, plugins, and output
description: Follow an API spec through Kubb's pipeline, from adapter to AST, plugins, printing, and writing, and see which extension point to use.
outline:
  - 2
  - 3
order: 3
navigation:
  title: Architecture
  icon: i-iconoir-cube
---

# Architecture

Kubb runs your spec through one pipeline. You choose the adapter and the plugins, and Kubb prints and writes the files they emit.

::architecture-pipeline
::

| Stage                 | Job                                        | Output                     |
| --------------------- | ------------------------------------------ | -------------------------- |
| [Adapter](#adapters)  | Reads the spec and resolves references     | An `InputNode`             |
| [AST](#ast)           | Describes schemas and operations neutrally | Schema and operation nodes |
| [Plugins](#plugins)   | Run templates that pick files to emit      | `FileNode`s                |
| [Printing](#printing) | Prints each file's nodes                   | Source code                |
| [Writing](#writing)   | Writes the files                           | Files on disk              |

For `GET /pet/{petId}`, `plugin-ts` emits the `Pet` type and `plugin-axios` a `getPetById` function that imports it, as [Generate your first client](/docs/6.x/tutorials/quickstart) shows.

## Adapters {#adapters}

An adapter handles format specifics: references, nullability, discriminators, and formats. The default is the [OpenAPI adapter](/extensions/kubb-labs/adapter-oas), and a [custom adapter](/docs/6.x/reference/kit/adapters) maps another format to the same AST.

::flow-diagram{preset="adapter"}
::

## AST {#ast}

Plugins share the adapter's AST, so none resolves references itself. An `InputNode` holds the schemas and the operations, whose parameters, bodies, and responses link to schema nodes.

::ast-tree
::

Every node has a `kind`, and schema nodes also have a `type`. See [AST and node builders](/docs/6.x/reference/kit/ast).

## Plugins {#plugins}

Each plugin owns one output. [`defineExtension({ kind: 'plugin' })`](/docs/6.x/reference/kit/plugins) returns the factory you call in `kubb.config.ts`, and its `setup` registers templates, a resolver, and macros.

::plugin-anatomy
::

### Templates {#templates}

A template turns AST nodes of one kind into files. `render` returns [JSX](/docs/6.x/reference/jsx) or `FileNode`s. See [Templates](/docs/6.x/reference/kit/templates).

| `kind`       | `render` runs                                          |
| ------------ | ------------------------------------------------------ |
| `Schema`     | Once per schema of the spec that its filters keep      |
| `Operation`  | Once per operation that its filters keep               |
| `Operations` | Once per plugin, with every operation its filters keep |

### Resolvers {#resolvers}

A resolver decides identifiers, file names, and paths. Dependent plugins read it, so renamed types still import correctly. See [Resolvers](/docs/6.x/how-to/customize#resolvers).

### Macros and printers {#macros}

A macro rewrites AST nodes before templates see them, for every plugin when set on the adapter, or for one plugin. A printer turns a schema node into code for one target, such as a Zod expression. See [Macros](/docs/6.x/how-to/customize#macros) and [Printers](/docs/6.x/how-to/customize#printers).

### Lifecycle {#lifecycle}

::lifecycle-timeline
::

1. The adapter parses the spec, and Kubb runs the adapter's macros on the result.
2. Each plugin's `setup` runs once, in [plugin order](#dependencies).
3. Kubb walks the AST once, schemas first. Each node goes through every plugin: its macros, its `include`, `exclude`, and `override` filters, then its `Schema` or `Operation` templates.
4. Each plugin's `Operations` templates run.
5. Each plugin's [`finalize`](/docs/6.x/reference/kit/plugins#finalize) adds its last files, such as barrels.
6. Kubb prints every file and writes it.
7. Format, lint, and `postGenerate` run when configured, unless the build has an error.

[Hooks and events](/docs/6.x/reference/kit/hooks) lists what Kubb sends and calls at each step.

### Dependencies and ordering {#dependencies}

Kubb runs plugins in their `plugins` order, and places each after its [dependencies](/docs/6.x/reference/kit/extensions#dependencies). A cycle fails the build. `plugin-ts` runs before `plugin-axios`, which depends on it. `plugin-barrel` writes its barrels in `finalize`, so it sees every file the templates wrote, wherever it stands in the list.

## Printing {#printing}

Kubb prints TypeScript and TSX itself. A `.ts`, `.js`, `.tsx`, or `.jsx` file gets its banner, imports, exports, source nodes, and footer printed in that order, and [`output.extension`](/docs/6.x/reference/configuration#outputextension) sets the extension on its relative imports. Kubb writes any other file, such as JSON or Markdown, as its sources joined.

::flow-diagram{preset="printing"}
::

## Writing {#writing}

Kubb writes each printed file to disk and skips a file whose content did not change.

Set [`output.write`](/docs/6.x/reference/configuration#outputwrite) to `false` to write nothing to the project. Each file in the result then holds its printed source as `text`, for a test or for code that sends the output somewhere else.

## Choose an extension {#choose-an-extension}

Use an existing [plugin](/extensions/kind/plugins) when one fits. Otherwise, build one with `kubb/kit`, which ships with `kubb`.

| Extension | Example                          | Start with                                              |
| --------- | -------------------------------- | ------------------------------------------------------- |
| Adapter   | Read a format other than OpenAPI | [Adapters](/docs/6.x/reference/kit/adapters)            |
| Plugin    | Generate a new kind of file      | [Create a plugin](/docs/6.x/tutorials/creating-plugins) |
| Macro     | Tag untagged operations          | [Macros](/docs/6.x/how-to/customize#macros)             |
| Printer   | Print `date` schemas as `Date`   | [Printers](/docs/6.x/how-to/customize#printers)         |
| Resolver  | Move model files into a folder   | [Resolvers](/docs/6.x/how-to/customize#resolvers)       |
