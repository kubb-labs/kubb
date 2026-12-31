---
'@kubb/renderer-jsx': patch
---

Install `@kubb/ast` as a dependency of `@kubb/renderer-jsx` instead of a peer dependency.

An npm upgrade from v5 kept the old `@kubb/renderer-jsx` in place, and `kubb generate` failed with `Cannot find module '@kubb/renderer-jsx'`. Yarn Plug'n'Play projects no longer need to add `@kubb/ast` themselves.
