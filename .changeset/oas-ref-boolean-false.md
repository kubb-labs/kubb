---
'@kubb/adapter-oas': patch
---

Resolve a `$ref` to a boolean `false` schema component as `never`. It used to report `KUBB_REF_NOT_FOUND` and generate `unknown`.
