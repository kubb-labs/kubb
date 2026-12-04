---
'@kubb/kit': patch
'@kubb/plugin-barrel': patch
---

Installing a plugin next to `kubb` no longer warns about an unmet peer dependency on `@kubb/ast` or `@kubb/core`. `@kubb/kit` and `@kubb/plugin-barrel` now list both as dependencies with a caret range, so the package manager reuses the copy that `kubb` installs.
