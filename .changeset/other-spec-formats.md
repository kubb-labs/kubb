---
'@kubb/core': minor
'@kubb/kit': minor
---

Treat a spec of another format, such as AsyncAPI, the same as OpenAPI.

- `output.defaultBanner: 'full'` prints `Version: 1.0.0` instead of `OpenAPI spec version: 1.0.0`. The value always was the version of your API, so this changes that line in every generated file.
- A one-line YAML `input` with any key, such as `asyncapi: 3.0.0`, is read as a spec and not as a file path.
- `include`, `exclude`, and `override` match a node of a new kind on the fields it has, so `tag` works on any node with `tags`.
