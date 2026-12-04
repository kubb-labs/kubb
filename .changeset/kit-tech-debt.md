---
'@kubb/kit': patch
'@kubb/renderer-jsx': patch
---

Fix variant edge cases in `@kubb/kit` and report dropped JSX in `@kubb/renderer-jsx`.

- `resolver.default.options` with `variant` returns `null` for a name that no template or `variants` entry declares for the node.
- `from()` and `file(node, { plugin })` without `{ variant }` follow the `default` output, so an excluded or moved `default` gets no import or the moved path.
- `from()` gives no import for a template variant whose function returns `false` for the node.
- An `override` that sets `exclude`, `include`, `override`, or `variants` no longer changes which variants render.
- An empty `include` keeps every operation, as it already kept every schema.
- The dropped-variant warning now names the repeated declarations, warns on a partial overlap or a collision between two variants, and ignores a name written with another `export` or space.
- `resolver.default.options` no longer returns a cached result for other `exclude`, `include`, or `override` lists.
- `DEFAULT_VARIANT` is exported.
- `TemplateContext['printer']` is typed as possibly `undefined`, as it is without `setPrinter`.
- `jsxRenderer` keeps the code inside an `<Origin>` in a declaration body, and throws `KUBB_RENDER_FAILED` for another host there, such as `<Code>` or `<Raw>`, instead of dropping it.
