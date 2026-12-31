# @kubb/schema-json

Converts JSON Schema into Kubb AST schema nodes. `@kubb/adapter-oas` uses it for the schemas of an OpenAPI document.

> [!WARNING]
> This package is experimental. Its API can change in any release.

## Usage

```ts
import { createRefs, createSchemaParser, type SchemaObject } from '@kubb/schema-json'

const schema: SchemaObject = {
  type: 'object',
  properties: { owner: { $ref: '#/$defs/Owner' } },
  $defs: { Owner: { type: 'object', properties: { name: { type: 'string' } } } },
}

const parser = createSchemaParser({
  refs: createRefs({ document: schema }),
  definitions: schema.$defs,
})

const pet = parser.parse({ schema, name: 'Pet' }) // SchemaNode of type `object`
```

`createRefs` resolves each `$ref` in `document`. It expects the named schemas under `#/$defs/`. When the document keeps them in another place, set `schemaPrefix`, such as `#/components/schemas/` for OpenAPI.
