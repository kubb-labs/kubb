---
'@kubb/kit': patch
'@kubb/renderer-jsx': patch
---

Resolve variants the same way in the visitor, `from()`, `file()` and `resolver.default.options`.

- `resolver.default.options` returns `null` for a variant that no template or `variants` entry declares for the node.
- The dropped-variant warning names the repeated declarations and also fires when two variants collide.
- `jsxRenderer` throws `KUBB_RENDER_FAILED` for `<Code>` or `<Raw>` inside a declaration body instead of dropping it.
