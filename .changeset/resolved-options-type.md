---
'@kubb/core': patch
---

Fix the type of `ctx.options` in a template. It is the resolved options again. It also had the type of the options that a user passes, so a correct comparison such as `ctx.options.enum.type !== 'inlineLiteral'` was a type error.
