---
'@kubb/kit': minor
---

Type `ctx.printer` in a template as possibly `undefined`. A template must handle a plugin without a printer, for example with `if (!ctx.printer) return null`.
