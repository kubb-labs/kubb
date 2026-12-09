---
'@kubb/core': minor
'@kubb/kit': minor
---

`kubb-extension.json` takes `provides` and `requires`. An extension lists the capabilities it gives the other extensions in `provides`, such as `[{ "name": "types" }]`, with an optional `when` for the option values the capability depends on. An extension that needs one from any provider lists its name in `requires`. Use them over `dependencies` when more than one extension can fill the need, such as operation types from `plugin-ts` or from `plugin-zod` with `inferred`.
