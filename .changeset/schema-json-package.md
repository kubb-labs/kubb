---
'@kubb/schema-json': minor
---

Add `@kubb/schema-json`, an experimental package that converts JSON Schema into Kubb schema nodes.

```ts
const parser = createSchemaParser({ refs: createRefs({ document: schema }), definitions: schema.$defs })
const pet = parser.parse({ schema, name: 'Pet' })
```
