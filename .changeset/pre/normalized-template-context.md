---
'@kubb/core': patch
---

The template context is typed with the normalized plugin, which is what the build passes at runtime.

- `ctx.plugin` is a `NormalizedPlugin`, so it includes `dependencies` and the normalized `options`.
- `ctx.options` includes `output`, `include`, `exclude`, and `override`.
- `ctx.getPlugin` and `ctx.requirePlugin` return a `NormalizedPlugin`.

Code that reads these members works as before. A `TemplateContext` built by hand, such as a test fixture, must pass the normalized shape.
