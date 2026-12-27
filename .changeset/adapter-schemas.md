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
