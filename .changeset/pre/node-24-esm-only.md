---
'@kubb/adapter-oas': major
'@kubb/ast': major
'@kubb/build': major
'@kubb/cli': major
'@kubb/core': major
'@kubb/kit': major
'@kubb/plugin-barrel': major
'@kubb/renderer-jsx': major
'@kubb/sandbox': major
'@kubb/schema-json': major
'@kubb/studio': major
'kubb': major
'unplugin-kubb': major
---

Require Node.js 24 or later and ship every package as ESM only.

- Node.js 22 and 23 no longer work.
- The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
- To upgrade, move your project, CI, and Docker images to Node.js 24 or later.

```diff [package.json]
- "engines": { "node": ">=22.22" }
+ "engines": { "node": ">=24" }
```
