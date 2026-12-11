---
'@kubb/adapter-oas': patch
---

A `propertyNames` schema without a `type` now parses as a string key, so `plugin-zod` prints `z.record(z.string(), …)` instead of `z.record(z.unknown(), …)`, which fails Zod 4 type checking.
