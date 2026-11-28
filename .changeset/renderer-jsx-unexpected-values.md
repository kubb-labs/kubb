---
'@kubb/renderer-jsx': minor
---

A component that returns a Promise, a React element, or a plain object fails the render with `KUBB_RENDER_FAILED` instead of dropping its files. Keep components synchronous and set `jsxImportSource` to `@kubb/renderer-jsx`.
