# AST schema

`ast.json` is the source of truth for the `@kubb/ast` node tree. It describes every node kind, its fields, the helper types the nodes use, and the visitor tables, without tying them to TypeScript. A port of Kubb to another language only needs a new generator that reads this file.

## Regenerate

After you edit `ast.json`, run:

```sh
pnpm --filter @kubb/ast generate
```

`scripts/generate.ts` writes the files in `src/generated/` and formats them with oxfmt. Commit them with the schema change. `scripts/generate.test.ts` fails when they are stale. Never edit `src/generated/` by hand.

The generator writes:

| File           | Contents                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------ |
| `kinds.ts`     | `nodeKinds` and `schemaTypes`                                                                    |
| `nodes.ts`     | Every node and helper type, plus `NodeKind`, `Node`, `SchemaType`, and `SchemaNodeByType`        |
| `visitor.ts`   | `VISITOR_KEYS`, `schemaCheckKeys`, `visitorKeys`, `VisitorKey`, `VISITOR_KEY_BY_KIND`, `Visitor` |
| `factories.ts` | The `createX` factories that only set `kind` or apply defaults                                   |

`src/nodes/*.ts` re-export the generated types and hold the factories with real logic, so import paths stay the same.

## Top-level keys

| Key           | Contents                                                                                       |
| ------------- | ---------------------------------------------------------------------------------------------- |
| `docs`        | Doc text for the declarations the generator builds itself, such as `nodeKinds` and `Visitor`   |
| `nodes`       | One entry per node kind, in `nodeKinds` order                                                  |
| `schemaTypes` | One entry per schema `type`, in `schemaTypes` order, with the node type it narrows to (`node`) |
| `types`       | Every named type, in output order                                                              |

Doc text is Markdown. Write it as a string, or as an array of lines when it spans several lines.

## Nodes

| Field      | Meaning                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------- |
| `kind`     | The `kind` string, for example `"Schema"`                                                     |
| `key`      | The `nodeKinds` key, for example `"schema"`                                                   |
| `type`     | The name of the node type in `types`                                                          |
| `visitor`  | The visitor callback name. Leave it out when visitors skip the kind                           |
| `children` | Fields that hold child nodes, in traversal order                                              |
| `checks`   | Schema fields that hold checks rather than shape. Only the `Schema` node has them             |
| `factory`  | `"custom"` when the factory is written by hand in `src/nodes`, otherwise an object, see below |

A generated factory is named `create` plus the kind and takes one of these `style` values:

- `spread` takes every field except `kind` and adds `kind` last.
- `defaults` takes a partial node, fills each field's `default`, and adds `kind` last. Every required field needs a `default`.
- `args` takes the fields in `params` as positional arguments and returns `kind` first.
- `fields` takes one object with the fields in `params` and returns `kind` first.

## Types

A type has a `name`, an optional `doc` and `deprecated` note, and either:

- `fields`, with optional `extends`, for a struct. `extends` lists the types whose fields it includes. `{ "ref": "FunctionNode", "omit": ["kind"] }` includes all fields but `kind`.
- `type`, for an alias of any type expression.

`typeParams` declares generic parameters, each with a `name` and an optional `constraint` and `default`.

A field has a `name` and a `type`, plus these optional keys:

| Key          | Meaning                                                    |
| ------------ | ---------------------------------------------------------- |
| `optional`   | The field may be absent                                    |
| `nullable`   | The field may be `null`                                    |
| `forbidden`  | The field must be absent on this variant. It has no `type` |
| `default`    | The JSON value a `defaults` factory sets                   |
| `doc`        | Doc text                                                   |
| `deprecated` | Deprecation note, printed as `@deprecated`                 |

## Type expressions

| Form                             | Meaning                                                          |
| -------------------------------- | ---------------------------------------------------------------- |
| `"string"`                       | A primitive: `string`, `number`, `integer`, `boolean`, `unknown` |
| `"SchemaNode"`                   | Any other string names a type                                    |
| `{ "type": "string" }`           | A primitive, in the object form that can carry `ts`              |
| `{ "literal": "object" }`        | A string, number, boolean, or `null` literal                     |
| `{ "array": T }`                 | A list of `T`                                                    |
| `{ "map": T }`                   | A map from string keys to `T`                                    |
| `{ "ref": "Name", "args": [T] }` | A named type with type arguments                                 |
| `{ "param": "T" }`               | A type parameter                                                 |
| `{ "union": [A, B] }`            | One of the members                                               |
| `{ "object": [fields] }`         | An inline object, with fields as above                           |

TypeScript prints `integer` as `number`.

### TypeScript overrides

Any object form can carry a `ts` string. The TypeScript generator prints it in place of the neutral form, which other generators use. Keep the neutral form as close as the grammar allows. For example, `StatusCode` is a `string` with a template-literal override, and `HttpMethod` ends with a `string` member that TypeScript prints as `string & {}` so editors still suggest the known methods.
