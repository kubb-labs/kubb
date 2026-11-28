---
'@kubb/kit': minor
---

Type `ctx.printer` in a template as possibly `undefined`, as it is at runtime when the plugin registers no printer with `setPrinter`. Templates must handle a missing printer, for example with `if (!ctx.printer) return null`.
