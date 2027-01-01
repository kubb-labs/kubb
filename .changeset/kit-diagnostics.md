---
'kubb': major
'@kubb/kit': major
---

The types of `Diagnostics` from `kubb/kit` now list only what a plugin or adapter needs: `Error`, `code`, `isError`, `hasError`, `report`, and `register`.

For the other members, such as `from`, `errors`, `count`, and `format`, import `Diagnostics` from `@kubb/core`.
