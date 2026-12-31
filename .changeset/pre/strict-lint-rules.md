---
'@kubb/core': patch
'@kubb/kit': patch
---

`Diagnostics` and `Url` are plain objects, no longer classes with only static members. Calls such as `Diagnostics.report()`, `new Diagnostics.Error()`, and `Url.toPath()` work as before.

- `ResolvedPluginOptions` is a `type`, no longer an `interface`, so it can no longer be extended by declaration merging.
- `getPlugin`, `requirePlugin`, `getResolver`, and `from` on the template and setup contexts are typed as function properties. Taking them off the context, as in `render(node, { getResolver })`, passes the `unbound-method` lint rule.
