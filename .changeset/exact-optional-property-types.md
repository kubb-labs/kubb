---
'@kubb/ast': patch
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/renderer-jsx': patch
---

Accept `undefined` for optional options when your project turns on TypeScript's `exactOptionalPropertyTypes`.

Before, a config such as `{ output: { path: './src/gen', clean: undefined } }` failed to typecheck with that flag. The same goes for plugin options, `defineExtension`, `ctx.file()`, and the AST nodes a plugin builds. Projects without the flag see no difference.
