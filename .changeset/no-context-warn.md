---
'@kubb/core': major
---

Remove `ctx.warn` from the context that templates and `finalize` get. Kubb 5.46.0 and later mark it as deprecated. Call `Diagnostics.warn(message)`, which takes the same options and adds the name of the plugin.
