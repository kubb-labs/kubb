---
'@kubb/core': minor
---

A plugin can read the source document in `setup`, such as the bundled OpenAPI document. Use it instead of the deprecated `adapter.document`.

```ts
setup(options, { document }) {
  console.log(document)
  return options
}
```
