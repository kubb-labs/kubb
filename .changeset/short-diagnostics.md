---
'@kubb/core': minor
'@kubb/kit': minor
'kubb': minor
---

Report a problem from a plugin with only a message. Kubb adds the name of the plugin. The same code runs on Kubb v6.

- `Diagnostics.warn('Enum has no values')` and `Diagnostics.info('Skipped Pet')` report and continue.
- `Diagnostics.error('No support for Pet')` also continues, and the build fails at the end.
- `throw new Diagnostics.Error('No support for Pet')` stops the plugin right away. The object form still works.
- Each takes `code`, `help`, `location`, and `cause` as an optional second argument.

`ctx.warn()` is now deprecated, next to `ctx.error()` and `ctx.info()`. All three keep working in v5.

The `DiagnosticError` export of `@kubb/core` is now deprecated too. Use `Diagnostics.Error`, the same class.
