---
'@kubb/core': major
---

Remove three members of the context that templates and `finalize` get. Kubb 5.45.8 and later mark them as deprecated.

- `ctx.plugins`: use `ctx.getPlugin(name)`, or `ctx.config.plugins` for the list.
- `ctx.error(message)`: call `Diagnostics.error(message)`, or throw a `Diagnostics.Error` to stop the plugin.
- `ctx.info(message)`: call `Diagnostics.info(message)`.
