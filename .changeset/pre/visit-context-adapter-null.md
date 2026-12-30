---
'@kubb/core': patch
'@kubb/kit': patch
---

Type `ctx.adapter` in a plugin's `finalize` as `Adapter | null`, since a config can have no adapter.

- Templates and printers keep a `ctx.adapter` that is always set.
- A `finalize` that reads it needs a check, such as `ctx.adapter?.name`.
