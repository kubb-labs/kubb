---
'@kubb/ast': patch
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/renderer-jsx': patch
'kubb': patch
'unplugin-kubb': patch
---

Deprecate the APIs that Kubb v6 removes. They keep working in v5, and [Deprecations](https://kubb.dev/docs/5.x/reference/deprecations) lists what to use instead.

- Bundler imports from `unplugin-kubb`, such as `unplugin-kubb/vite`. Import `kubb/vite` instead.
- `applyDefaults` from `unplugin-kubb`.
- `provides`, `ctx.plugins`, `ctx.error()`, and `ctx.info()` in a plugin.
- `createRenamer`, `Renamer`, `text.dedent`, `isExtensionManifest`, and `manifestProblems` from `kubb/kit`.
- `Jsx`, `JsxNode`, and `createJsx`.
