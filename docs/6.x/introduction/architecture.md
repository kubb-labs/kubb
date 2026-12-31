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

Kubb runs your spec through one pipeline: an [adapter](#adapters) reads it into an [AST](#ast), [plugins](#plugins) turn that into files, and Kubb [prints](#printing) and [writes](#writing) them.

::architecture-pipeline
::

For `GET /pet/{petId}`, `plugin-ts` emits the `Pet` type and `plugin-axios` a `getPetById` function that imports it, as [Generate your first client](/docs/6.x/tutorials/quickstart) shows.

## Adapters {#adapters}

An adapter handles the specifics of a spec format, such as references and discriminators. The default is the [OpenAPI adapter](/extensions/kubb-labs/adapter-oas), and a [custom adapter](/docs/6.x/reference/kit/adapters) maps another format to the same AST.

::flow-diagram{preset="adapter"}
::

## AST {#ast}

Every plugin reads the same AST. See [AST and node builders](/docs/6.x/reference/kit/ast).

::ast-tree
::

## Plugins {#plugins}

Each plugin owns one output. [`defineExtension({ kind: 'plugin' })`](/docs/6.x/reference/kit/plugins) returns the factory you call in `kubb.config.ts`, and its `setup` registers these parts:

::plugin-anatomy
::

### Templates {#templates}

A [template](/docs/6.x/reference/kit/templates) handles one kind of node. Its `render` returns [JSX](/docs/6.x/reference/jsx) or `FileNode`s.

| `kind`       | `render` runs                                          |
| ------------ | ------------------------------------------------------ |
| `Schema`     | Once per schema of the spec that its filters keep      |
| `Operation`  | Once per operation that its filters keep               |
| `Operations` | Once per plugin, with every operation its filters keep |

### Resolvers {#resolvers}

A [resolver](/docs/6.x/how-to/customize#resolvers) decides identifiers, file names, and paths. Dependent plugins read it, so renamed types still import correctly.

### Macros and printers {#macros}

- A [macro](/docs/6.x/how-to/customize#macros) rewrites AST nodes before templates see them. On the adapter, it applies to every plugin. On a plugin, only to that one.
- A [printer](/docs/6.x/how-to/customize#printers) turns a schema node into code for one target, such as a Zod expression.

### Lifecycle {#lifecycle}

::lifecycle-timeline
::

1. The adapter parses the spec, and Kubb runs the adapter's macros on the result.
2. Each plugin's `setup` runs once, in [plugin order](#dependencies).
3. Kubb walks the AST once, schemas first. Each node goes through every plugin: its macros, its `include`, `exclude`, and `override` filters, then its `Schema` or `Operation` templates.
4. Each plugin's `Operations` templates run.
5. Each plugin's [`finalize`](/docs/6.x/reference/kit/plugins#finalize) adds its last files, such as an index.
6. Kubb adds the [barrel files](/docs/6.x/reference/barrels).
7. Kubb prints every file and writes it.
8. Format, lint, and `postGenerate` run when configured, unless the build has an error.

[Hooks and events](/docs/6.x/reference/kit/hooks) lists what Kubb sends and calls at each step.

### Dependencies and ordering {#dependencies}

- Kubb runs plugins in their `plugins` order, and places each after its [dependencies](/docs/6.x/reference/kit/extensions#dependencies). `plugin-axios` depends on `plugin-ts`, so `plugin-ts` runs first.
- A cycle fails the build.
- Kubb writes the barrels after the `finalize` of every plugin, so they include every file the plugins wrote.

## Printing {#printing}

- Kubb prints a `.ts`, `.js`, `.tsx`, or `.jsx` file in this order: banner, imports, exports, source nodes, footer.
- [`output.extension`](/docs/6.x/reference/configuration#outputextension) sets the extension on its relative imports.
- Any other file, such as JSON or Markdown, is its sources joined.

::flow-diagram{preset="printing"}
::

## Writing {#writing}

- Kubb skips a file whose content did not change.
- With [`output.write: false`](/docs/6.x/reference/configuration#outputwrite), it writes nothing to the project. The result then holds each file's source as `text`, for a test or a script.

## Choose an extension {#choose-an-extension}

Use an existing [plugin](/extensions/kind/plugins) when one fits. Otherwise, build one with `kubb/kit`, which ships with `kubb`.

| Extension | Example                          | Start with                                              |
| --------- | -------------------------------- | ------------------------------------------------------- |
| Adapter   | Read a format other than OpenAPI | [Adapters](/docs/6.x/reference/kit/adapters)            |
| Plugin    | Generate a new kind of file      | [Create a plugin](/docs/6.x/tutorials/creating-plugins) |
| Macro     | Tag untagged operations          | [Macros](/docs/6.x/how-to/customize#macros)             |
| Printer   | Print `date` schemas as `Date`   | [Printers](/docs/6.x/how-to/customize#printers)         |
| Resolver  | Move model files into a folder   | [Resolvers](/docs/6.x/how-to/customize#resolvers)       |
