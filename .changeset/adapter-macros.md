---
'@kubb/core': minor
'@kubb/adapter-oas': minor
---

Add `macros` to `adapterOas()`, so one macro rewrites the schemas and operations every plugin reads. A custom adapter supports it by returning `macros` next to `parse`.
