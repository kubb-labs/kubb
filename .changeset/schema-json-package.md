---
'@kubb/schema-json': minor
---

Add `@kubb/schema-json`, an experimental package that converts JSON Schema into Kubb AST schema nodes. `@kubb/adapter-oas` now uses it for the schemas of an OpenAPI document. The generated output stays the same.

```ts
const parser = createSchemaParser({ refs: createRefs({ document: schema }), definitions: schema.$defs })
const pet = parser.parse({ schema, name: 'Pet' })
```
