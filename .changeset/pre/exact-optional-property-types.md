---
'@kubb/adapter-oas': patch
'@kubb/ast': patch
'@kubb/build': patch
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/renderer-jsx': patch
'@kubb/sandbox': patch
'@kubb/schema-json': patch
'@kubb/studio': patch
'unplugin-kubb': patch
---

Accept `undefined` for optional options when your project turns on TypeScript's `exactOptionalPropertyTypes`.

Before, a config such as `{ output: { path: './src/gen', clean: undefined } }` failed to typecheck with that flag. The same goes for plugin and adapter options, `defineExtension`, `ctx.file()`, JSX props such as `<Origin pointer>`, and the AST nodes a plugin builds. Projects without the flag see no difference.
