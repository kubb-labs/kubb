---
'@kubb/core': major
---

Remove three members of the context that templates and `finalize` get. Kubb 5.45.8 and later mark them as deprecated.

- `ctx.plugins`: use `ctx.getPlugin(name)`, or `ctx.config.plugins` for the list.
- `ctx.error()`: throw a `Diagnostics.Error`, or call `Diagnostics.report` to continue.
- `ctx.info()`: call `Diagnostics.report` with `severity: 'info'`.
