---
'@kubb/kit': minor
'@kubb/adapter-oas': patch
---

Add `schemas` and `rules` to an adapter, so an adapter for any spec fills the tree the same way. `schemas.add` names a schema of the spec and returns a reference to it. The `rules` of the adapter turn each schema into a node. Kit itself knows no schema format.

```ts
const columnRule = defineSchemaRule<{ type: 'string' | 'integer' }>({
  match: () => true,
  convert: ({ schema }) => ast.factory.createSchema({ type: schema.type }),
})

export const adapterTables = defineExtension({
  kind: 'adapter',
  meta: { name: 'tables' },
  match: (value) => 'columns' in value,
  rules: () => [columnRule],
  parse({ document, schemas }) {
    for (const { key, value, pointer } of document.entries('#/columns')) {
      schemas.add({ name: key, schema: value, pointer })
    }

    return {}
  },
})
```

`@kubb/adapter-oas` now exports `createJsonSchemaRule`, the rule that reads JSON Schema, for an adapter whose spec holds JSON Schemas, such as AsyncAPI. The OpenAPI adapter uses it itself, with `nullable`, `example`, `externalDocs` and `discriminator` as rules on top.

Generated code stays the same, except in these rare cases:

- An `allOf` member that holds only `xml`, `externalDocs` or `discriminator` no longer adds an empty type to the intersection.
- In an OpenAPI 3.1 spec, a list of titled `const` values with `nullable` on a value becomes an enum.
- A `$ref` deep into a component, such as `#/components/schemas/Pet/properties/owner`, is read where it is used. Before, it pointed at a type that was never generated.
- A `$ref` to the schema of a named response or request body becomes a reference to that type.
- A schema that got a new name after a name clash keeps its discriminator value.
