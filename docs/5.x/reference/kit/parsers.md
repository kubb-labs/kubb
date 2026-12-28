---
layout: doc
title: Parsers - Print generated files as source code
description: Define a Kubb parser with defineExtension and kind parser. It turns the AST of a generated file into the source written to disk.
outline:
  - 2
  - 3
order: 6
navigation:
  title: Parsers
  icon: i-iconoir-code
---

# Parsers

A parser turns a `FileNode` into the source text Kubb writes. Define one with [`defineExtension`](/docs/5.x/reference/kit/extensions#define-extension) and `kind: 'parser'`.

> [!TIP]
> Without `parsers`, `defineConfig` adds `parserTs()` and `parserTsx()` from [`@kubb/parser-ts`](/extensions/kubb-labs/parser-ts). Write one only for another language, such as Python.

## Parser definition {#parser-definition}

Set the [members](#parser-members) next to `meta`. [`meta`](/docs/5.x/reference/kit/extensions#meta) and the [factory statics](/docs/5.x/reference/kit/extensions#factory-statics) work as for every extension.

```typescript [parserText.ts]
import { defineExtension } from 'kubb/kit'

type Options = { separator?: string }

export const parserText = defineExtension<Options, object, unknown, Required<Options>>({
  kind: 'parser',
  meta: { name: 'text', version: '1.0.0' },
  setup({ separator = '\n' }) {
    this.setOptions({ separator })
  },
  match: (file) => file.extname === '.txt',
  parse: (file, { options }) =>
    file.sources
      .flatMap((source) => source.nodes ?? [])
      .map((node) => (node.kind === 'Text' ? node.value : ''))
      .join(options.separator),
  print: (...nodes) => nodes.map(String).join('\n'),
})
```

> [!WARNING]
> A non-empty `parsers` array replaces the defaults. An empty one keeps them. To keep TypeScript output, list its parsers: `parsers: [parserTs(), parserTsx(), parserText()]`.

### Parser members {#parser-members}

| Member   | Type                                                        | Required | Purpose                                                                                                                                                                                                                                                                  |
| -------- | ----------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `setup`  | `(options: TOptions, kubb: ExtensionSetupContext) => void`  | No       | Resolves the user's options for `parse`, with `setOptions` on `this`, on `kubb`, or as a composable.                                                                                                                                                                                                    |
| `match`  | `(file: FileNode) => boolean`                               | Yes      | Tells whether this parser prints the file. Check the path or `meta`, such as `file.extname`, since `inline` can change `imports` and `sources`. When several parsers match, the last one in the config wins. A file no parser matches is written as its sources, joined. |
| `parse`  | `(file: FileNode, context: { options }) => string`          | Yes      | Prints a file's sources, once per file after every plugin. Must be synchronous. `options` is the user's options with what `setOptions` set merged onto them.                                                                                         |
| `print`  | `(...nodes: TNode[]) => string`                             | Yes      | Prints compiler nodes for plugins, such as `ts.Node` for `parserTs`.                                                                                                                                                                                                     |
| `inline` | `(files: ReadonlyArray<FileNode>) => InlineResult`          | No       | Once per run, before barrels, moves [inline sources](/docs/5.x/reference/jsx#inline-sources) into their importers. Returns `{ files, virtualPaths, problems }`.                                                                                                          |
| `copy`   | `(file: FileNode, source: string) => UserFileNode`          | No       | Describes a `copy` template as nodes, such as `ImportNode`s, for `parse`. Without it, Kubb copies the file as is.                                                                                                                                                        |
| `find`   | `(text: string) => Array<{ name: string; offset: number }>` | No       | Each top-level declaration with its name's UTF-16 offset, so Kubb Studio links code to the spec.                                                                                                                                                                         |

`parserTs` has `inline`, `copy` and `find`.

## Parser naming {#parser-naming}

| Surface     | Pattern                                          | Example                      |
| ----------- | ------------------------------------------------ | ---------------------------- |
| npm package | `@<scope>/parser-<name>` or `kubb-parser-<name>` | `@kubb/parser-ts`            |
| `meta.name` | Output language or format, lowercase             | `'typescript'`, `'text'`     |
| Factory     | `parser<Name>`                                   | `parserTs`, `parserText`     |

## Parser selection {#parser-selection}

When two parsers in [`parsers`](/docs/5.x/reference/configuration#parsers) register one extension, the last wins. When none handles an extension, Kubb joins the file's sources as is.
