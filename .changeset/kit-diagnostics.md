---
'kubb': minor
'@kubb/core': major
'@kubb/kit': minor
---

Report a problem from a plugin with only a message. Kubb adds the name of the plugin.

- `Diagnostics.warn('Enum has no values')` and `Diagnostics.info('Skipped Pet')` report and continue.
- `Diagnostics.error('No support for Pet')` also continues, and the build fails at the end.
- `throw new Diagnostics.Error('No support for Pet')` stops the plugin right away. The object form still works.
- Each takes `code`, `help`, `location`, and `cause` as an optional second argument.

Remove the `DiagnosticError` export from `@kubb/core`. Use `Diagnostics.Error`, the same class.
