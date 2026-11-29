<div align="center">
  <a href="https://kubb.dev" target="_blank" rel="noopener noreferrer">
    <img src="https://kubb.dev/og.png" alt="Kubb banner">
  </a>

[![npm version][npm-version-src]][npm-version-href]
[![npm downloads][npm-downloads-src]][npm-downloads-href]
[![Stars][stars-src]][stars-href]
[![License][license-src]][license-href]
[![Node][node-src]][node-href]

<h4>
<a href="https://kubb.dev" target="_blank">Documentation</a>
<span> · </span>
<a href="https://github.com/kubb-labs/kubb/issues/" target="_blank">Report Bug</a>
<span> · </span>
<a href="https://github.com/kubb-labs/kubb/issues/" target="_blank">Request Feature</a>
</h4>
</div>

<br />

# @kubb/ast

### Spec-agnostic AST layer for Kubb

Defines the node tree, visitor pattern, factory functions, and type guards used across every Kubb code generation plugin.

## Imports

| Path                            | Contents                                                                                                          |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `@kubb/ast`                     | Runtime: node definitions, guards, visitor, macro engine, constants                                               |
| `ast.factory` (via `@kubb/ast`) | Node constructors (`createSchema`, `createFile`, and friends), the `ts.factory` analogue                          |
| `kubb/kit`                      | Re-exports the `ast` and `factory` namespaces, the way most Kubb code reaches the AST without a direct dependency |

`@kubb/ast` is an internal library. Inside the Kubb ecosystem the whole surface travels on the `ast` namespace from `kubb/kit`, so plugins and templates reach it there instead of depending on this package directly. The examples below import from `@kubb/ast` for clarity; through `kubb/kit` the same calls read as `ast.node.transform`, `ast.factory.createSchema`, and so on.

## Node tree

```
InputNode
├── schemas: SchemaNode[]
└── operations: OperationNode[]
    ├── parameters: ParameterNode[]        → schema: SchemaNode
    ├── requestBody?: RequestBodyNode      → content?: ContentNode[]
    └── responses: ResponseNode[]
        ├── content?: ContentNode[]
        └── headers?: ParameterNode[]

ContentNode
  schema?: SchemaNode
  stream?: { schema?: SchemaNode }

SchemaNode (discriminated union)
  object        → properties: PropertyNode[] → schema: SchemaNode
                  additionalProperties?: SchemaNode | boolean
                  patternProperties?: Record<string, SchemaNode>
                  propertyNames?: SchemaNode
  array | tuple → items: SchemaNode[], rest?: SchemaNode
  union | intersection | not → members: SchemaNode[]
  enum | ref | string | number | integer | bigint
  boolean | null | any | unknown | void | never
  date | datetime | time | uuid | email | url | ipv4 | ipv6 | blob
```

## Usage

### Factory

Constructors are available as `ast.factory` from `@kubb/ast`, mirroring `ts.factory.createX`.

```ts
import { ast } from '@kubb/ast'

const { createInput, createSchema, createProperty } = ast.factory

const root = createInput({
  schemas: [
    createSchema({
      name: 'Pet',
      type: 'object',
      properties: [
        createProperty({
          name: 'id',
          schema: createSchema({ type: 'integer' }),
          required: true,
        }),
        createProperty({
          name: 'name',
          schema: createSchema({ type: 'string' }),
          required: true,
        }),
      ],
    }),
  ],
})
```

### Visitor

```ts
import { ast } from '@kubb/ast'

// Immutable transformation
const updated = ast.node.transform(root, {
  schema(node) {
    return { ...node, description: 'generated' }
  },
})

// Extraction
const types = ast.node.collect<string>(root, {
  schema(node) {
    return node.type
  },
})
```

### Guards

```ts
import { ast } from '@kubb/ast'
import type { Node } from '@kubb/ast'

function process(node: Node) {
  if (node.kind === 'Schema') {
    const obj = ast.schema.narrow(node, 'object')
    obj?.properties?.forEach((p) => console.log(p.name))
  }
}
```

### Refs

```ts
import { ast } from '@kubb/ast'

ast.ref.getName({ kind: 'Schema', type: 'ref', ref: '#/components/schemas/Pet' }) // 'Pet'
```

## Adding a node

Adding a node touches four files, and a fifth when the node has children or a visitor callback.

1. Define the node type and its `createFoo` function in its own `src/nodes/*.ts` file. Add the kind to `nodeKinds` in `src/constants.ts`. `NodeKind` in `src/nodes/base.ts` derives from it.
2. Add the type to the `Node` union and re-export `createFoo` in `src/nodes/index.ts`, and export the type from `src/types.ts`.
3. When the node has children or a visitor callback, add it to `VISITOR_KEYS` and `VISITOR_KEY_BY_KIND` in `src/visitor.ts`.

## Supporting Kubb

Kubb is an open source project, and its development is funded entirely by sponsors. If you would like to become a sponsor, please consider:

- [Become a Sponsor on GitHub](https://github.com/sponsors/stijnvanhulle)
- [See sponsorship tiers and our sponsors](https://kubb.dev/sponsors)

<p align="center">
  <a href="https://github.com/sponsors/stijnvanhulle">
    <img src="https://raw.githubusercontent.com/stijnvanhulle/sponsors/main/sponsors.svg" alt="My sponsors" />
  </a>
</p>

## License

[MIT](https://github.com/kubb-labs/kubb/blob/main/licenses/LICENSE-MIT)

<!-- Badges -->

[npm-version-src]: https://shieldcn.dev/npm/v/@kubb/ast.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[npm-version-href]: https://npmx.dev/package/@kubb/ast
[npm-downloads-src]: https://shieldcn.dev/npm/dm/@kubb/ast.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[npm-downloads-href]: https://npmx.dev/package/@kubb/ast
[stars-src]: https://shieldcn.dev/github/stars/kubb-labs/kubb.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[stars-href]: https://github.com/kubb-labs/kubb
[license-src]: https://shieldcn.dev/npm/license/@kubb/ast.svg?variant=secondary&size=xs&theme=zinc
[license-href]: https://github.com/kubb-labs/kubb/blob/main/LICENSE
[node-src]: https://shieldcn.dev/npm/node/@kubb/ast.svg?variant=secondary&size=xs&theme=zinc&mode=dark
[node-href]: https://npmx.dev/package/@kubb/ast
