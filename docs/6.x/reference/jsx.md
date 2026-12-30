---
layout: doc
title: JSX - kubb/jsx component reference
description: 'Reference for kubb/jsx, backed by @kubb/renderer-jsx: the tsconfig setup, renderJsx, and the props of every built-in component.'
outline:
  - 2
  - 3
order: 5
navigation:
  title: JSX
  icon: i-iconoir-code
---

# JSX

`kubb/jsx` describes a template's files in JSX instead of [`ast.factory`](/docs/6.x/reference/kit/ast#factory-functions) node builders.

A template returns the JSX, and kit turns it into files. For a file JSX does not cover, return a `FileNode` built with `ast.factory`.

> [!WARNING]
> Kubb JSX does not use React. Components run once as plain functions, so hooks, suspense, and class components do not work.

## Setup

Point `tsconfig.json` at the `kubb/jsx` runtime instead of React.

```json [tsconfig.json]
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "kubb/jsx"
  }
}
```

::collapsible{name="the mistakes that break the output"}

| Mistake                                                                    | Result                                                                                                                    |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| An `async` component                                                       | The build fails with [`KUBB_RENDER_FAILED`](/docs/6.x/reference/diagnostics#kubb-render-failed)                           |
| An element from another JSX runtime inside a Kubb element                  | The build fails with `KUBB_RENDER_FAILED`                                                                                 |
| A template that returns an element from another JSX runtime, such as React | No file, and only a [`KUBB_PLUGIN_WARNING`](/docs/6.x/reference/diagnostics#kubb-plugin-warning). Check `jsxImportSource` |

::

## `renderJsx()`

`renderJsx(element)` returns the `FileNode`s of a JSX element. Templates do not need it. Use it to test a component:

```tsx [render.tsx]
import { File, Type, renderJsx } from 'kubb/jsx'

const [file] = renderJsx(
  <File baseName="petStore.ts" path="src/gen/petStore.ts">
    <Type export name="Pet">
      {'{ id: number }'}
    </Type>
  </File>,
)
```

## Built-in components

Inside `Code`, `Raw`, or a [JavaScript component](#javascript), `<br />` adds one blank line between two blocks. It adds nothing at the start or the end, or when repeated.

### Choose a component {#choose-a-component}

Everything in a `File` is an import, an export, or a source block:

| The content is                                          | Use                                                                         | Barrels list it    |
| ------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------ |
| A declaration written in JSX                            | [`Const`](#const), [`Type`](#type) or [`Function`](#function) with `export` | Yes, when exported |
| A declaration a printer or a template already printed   | [`Code`](#code) with `export`                                               | Yes, when exported |
| Text that declares nothing, such as a statement or JSON | [`Raw`](#raw)                                                               | No                 |

### Core

#### `File` {#file}

With `baseName` and `path`, `File` declares a generated file. Without them, it renders its children inline. Put text in a `Code` or `Raw`, because text directly in a `File` throws.

| Prop       | Type                        | Description                                                                                    |
| ---------- | --------------------------- | ---------------------------------------------------------------------------------------------- |
| `baseName` | `` `${string}.${string}` `` | The file name, such as `petStore.ts`                                                           |
| `path`     | `string`                    | The full output path                                                                           |
| `meta?`    | `object \| null`            | Metadata for plugins to read                                                                   |
| `banner?`  | `string \| null`            | Text before the source blocks                                                                  |
| `footer?`  | `string \| null`            | Text after the source blocks                                                                   |
| `copy?`    | `string \| null`            | The absolute path of a file to [copy](#inline-sources) into the output                         |
| `inline?`  | `boolean \| null`           | Never writes the file, and [inlines](#inline-sources) its declarations where they are imported |

#### `Code` {#code}

A declaration already printed as text, in any language, such as a schema from a printer.

| Prop       | Type                | Description                                                               |
| ---------- | ------------------- | ------------------------------------------------------------------------- |
| `name`     | `string`            | The declared name, for barrels and deduplication                          |
| `export?`  | `boolean`           | Lists the declaration in barrels. The text needs its own `export` too     |
| `default?` | `boolean`           | Marks the declaration as the default export, which barrels skip           |
| `space?`   | `'type' \| 'value'` | Default: `'value'`, or `'type'` when the first child is a [`Type`](#type) |

Imports and barrels of a `'type'` declaration print `type`.

```tsx
<Code name="petSchema" export>
  {printer.print(node)}
</Code>
```

#### `Raw` {#raw}

Text in the enclosing `File` that declares nothing, such as `faker.seed(1)`, JSON, or markdown, written as is.

| Prop    | Type     | Description                                                                      |
| ------- | -------- | -------------------------------------------------------------------------------- |
| `name?` | `string` | Keys deduplication, so a block several templates add to one file is written once |

#### `Origin` {#origin}

Records the input location of its sources for go to definition, such as in openapi-import. Use it when one template covers several input parts. Without it, a source gets the generated node's location. An inner `Origin` wins.

| Prop       | Type     | Description                                                                            |
| ---------- | -------- | -------------------------------------------------------------------------------------- |
| `pointer?` | `string` | The location in the form the adapter reads, such as `#/paths/~1pets/get/responses/200` |

```tsx
<Origin pointer={response.pointer}>
  <Type export name="GetPetsStatus200">
    {printer.print(response.schema)}
  </Type>
</Origin>
```

#### `File.Import` {#file-import}

An import at the top of the enclosing `File`.

| Prop    | Type                                                                 | Description                                                                                                                          |
| ------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `names` | `Array<{ name: string; alias?: string; space?: 'type' \| 'value' }>` | The names to import. Without `space`, a value                                                                                        |
| `path`  | `string`                                                             | The module to import from                                                                                                            |
| `root?` | `string \| null`                                                     | The file the import is relative to. Without it, only paths from [`ctx.from`](/docs/6.x/reference/kit/templates#from) become relative |

- `name` is a name in the module, `'default'` for its default export, or `'*'` for the whole module.
- `alias` is the local name. `'default'` and `'*'` need one, or Kubb leaves the import out.

```tsx
<File.Import names={[{ name: '*', alias: 'z', space: 'value' }]} path="zod" />
// import * as z from 'zod'

<File.Import names={[{ name: 'Pet', space: 'type' }]} root={target.path} path={types.path} />
// import type { Pet } from './models/Pet'
```

Kubb also leaves out:

- A name the file's sources do not use.
- An import without names, such as a side-effect import. Write it in a [`Raw`](#raw) block instead.

#### `File.Export` {#file-export}

An export at the top of the enclosing `File`. It takes `names` and `path` as `File.Import` does, and `{ name: '*' }` exports everything, under one `alias` when set.

```tsx
<File.Export names={[{ name: '*', alias: 'models', space: 'value' }]} path="./models" />
// export * as models from './models'
```

#### `Schema` {#schema}

Prints `node`, adds the printer's imports, and calls `children` with the code. It renders nothing when the printer returns nothing.

| Prop       | Type                               | Description                                                 |
| ---------- | ---------------------------------- | ----------------------------------------------------------- |
| `node`     | `SchemaNode`                       | The schema to print                                         |
| `printer`  | `Printer`                          | The printer, such as one built with `definePrinter`         |
| `children` | `(code: TOutput) => KubbReactNode` | Renders declarations for the printed code, usually a string |

```tsx
<Schema node={node} printer={printer}>
  {(code) => (
    <Const export name="petSchema">
      {code}
    </Const>
  )}
</Schema>
```

### JavaScript

These emit TypeScript. Directly in a `File`, each is a source block named after `name`. All of them take:

| Prop      | Type                                                | Description                                                                |
| --------- | --------------------------------------------------- | -------------------------------------------------------------------------- |
| `name`    | `string`                                            | The declared name                                                          |
| `export?` | `boolean \| null`                                   | Adds `export`, and lists the declaration in barrels unless it is `default` |
| `JSDoc?`  | `{ comments?: Array<string \| undefined> } \| null` | The JSDoc block                                                            |

#### `Const` {#const}

A `const` declaration, with the children as the initializer.

| Prop       | Type              | Description                           |
| ---------- | ----------------- | ------------------------------------- |
| `type?`    | `string \| null`  | The annotation after `const name:`    |
| `asConst?` | `boolean \| null` | Adds `as const` after the initializer |

```tsx
<Const export name="petSchema" type="z.ZodType<Pet>">{`z.object({ id: z.number() })`}</Const>
// export const petSchema: z.ZodType<Pet> = z.object({ id: z.number() })
```

#### `Function` {#function}

A function declaration, with the children as the body.

| Prop          | Type                              | Description                                         |
| ------------- | --------------------------------- | --------------------------------------------------- |
| `default?`    | `boolean \| null`                 | Adds `default` after `export`                       |
| `async?`      | `boolean \| null`                 | Adds `async` and wraps `returnType` in `Promise<…>` |
| `params?`     | `string \| null`                  | The parameter list                                  |
| `generics?`   | `string \| Array<string> \| null` | The type parameters. An array joins with commas     |
| `returnType?` | `string \| null`                  | The return type after `:`                           |

```tsx
<Function export async name="getPet" generics={['TData = Pet']} params="petId: string" returnType="TData">
  {body}
</Function>
// export async function getPet<TData = Pet>(petId: string): Promise<TData> { … }
```

#### `Function.Arrow` {#function-arrow}

An arrow function in a `const`. It takes every `Function` prop, plus `singleLine?: boolean | null` for an expression body without braces. With `export` and `default`, it prints `export default <name>` on its own line.

```tsx
<Function.Arrow export name="double" params="n: number" returnType="number" singleLine>{`n * 2`}</Function.Arrow>
// export const double = (n: number): number => n * 2
```

#### `Type` {#type}

A type alias or an interface, with the children as the type. Barrels re-export it with `export type`.

| Prop      | Type                    | Description                                                 |
| --------- | ----------------------- | ----------------------------------------------------------- |
| `syntax?` | `'type' \| 'interface'` | Default: `'type'`. `'interface'` needs object-type children |

```tsx
<Type export name="Pet" syntax="interface">{`{ id: number }`}</Type>
// export interface Pet { id: number }
```

### JSX {#jsx-components}

#### `Jsx` {#jsx-component}

Embeds one plain JSX string as is, fragments included, such as a component body in a `Function`.

```tsx
<Jsx>{'return <div>Hello</div>'}</Jsx>
```

## Copied and inline files {#inline-sources}

Kubb does not print the sources of a `File` with `copy` or `inline`.

::field-group

:::field{name="copy" type="string | null"}
Copies the file at this absolute path into the output, between `banner` and `footer`. The sources only tell barrels what the file exports.

In a `.ts`, `.tsx`, `.js`, or `.jsx` output file, Kubb also rewrites the imports:

- Relative `import` and `export … from` paths follow [`output.extension`](/docs/6.x/reference/configuration#outputextension), and move to the top.
- A side-effect import such as `import './setup.ts'`, or an import with attributes, stays in place as written. So does everything after it.

Any other file keeps its content as written.
:::

:::field{name="inline" type="boolean | null"}
Kubb never writes the file. A file that imports from it gets the `Const` or `Type`, and the imports its body needs.

- A type used once, or a bare name, goes in place of the name.
- Anything else becomes one local declaration, numbered on a clash, such as `Response2`.
- Importing a `Function` or printed `Code` reports [`KUBB_INLINE_FAILED`](/docs/6.x/reference/diagnostics#kubb-inline-failed), because neither has a body.
- Only `.ts`, `.js`, `.tsx`, and `.jsx` files absorb inline sources. Kubb inlines them before barrels run.
:::

::
