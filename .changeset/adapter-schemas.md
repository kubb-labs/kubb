---
'@kubb/kit': minor
'@kubb/adapter-oas': patch
---

Add `schemas` to `parse` of an adapter, so every adapter reads JSON Schema like the OpenAPI adapter does. `schemas.add` names a schema and returns a reference to it. `schemas.parse` turns a JSON Schema into a node.

```ts
parse({ document, schemas }) {
  for (const { key, value, pointer } of document.entries<{ payload: SchemaObject }>('#/components/messages')) {
    schemas.add({ name: key, schema: value.payload, pointer: `${pointer}/payload` })
  }

  return {}
}
```

Kubb itself reads plain JSON Schema. With `rules`, an adapter reads what its spec adds, such as `nullable` or a `discriminator`, or a schema that is not JSON Schema, such as a GraphQL type or a database table. `createDiscriminatorRule` and `plainRefRule` are ready-made rules.

```ts
rules: () => [
  {
    match: ({ schema }) => 'nullable' in schema,
    convert: ({ schema, next }) => ({ ...next(), nullable: (schema as { nullable?: boolean }).nullable || undefined }),
  },
]
```

The OpenAPI adapter now brings `nullable`, `example`, `externalDocs` and `discriminator` as rules. Generated code stays the same, except in two rare cases. An `allOf` member that holds only `xml`, `externalDocs` or `discriminator` no longer adds an empty type to the intersection. In an OpenAPI 3.1 spec, a list of titled `const` values with `nullable` on a value becomes an enum.
