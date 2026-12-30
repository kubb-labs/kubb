---
'@kubb/core': minor
'@kubb/kit': minor
---

Treat a spec of another format, such as AsyncAPI, the same as OpenAPI.

- Read a one-line YAML `input` with any key, such as `asyncapi: 3.0.0`, as a spec.
- Match `include`, `exclude`, and `override` on any node that has the field, such as `tag` on a node with `tags`.
- Print `Version` in the `'full'` banner, which changes that line in every generated file.

```diff
- * OpenAPI spec version: 1.0.0
+ * Version: 1.0.0
```
