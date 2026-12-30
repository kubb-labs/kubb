---
'@kubb/renderer-jsx': patch
---

Return complete `FileNode`s from `renderJsx`, with `kind`, `id`, `name` and `extname` set.

- `file.name` was `undefined` before, although its type is `string`.
- A template can return `renderJsx(element)[0]`. Kubb refused that file before.
