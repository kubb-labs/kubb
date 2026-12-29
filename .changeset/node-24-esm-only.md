---
'@kubb/adapter-oas': major
'@kubb/ast': major
'@kubb/build': major
'@kubb/cli': major
'@kubb/core': major
'@kubb/kit': major
'@kubb/parser-ts': major
'@kubb/plugin-barrel': major
'@kubb/renderer-jsx': major
'@kubb/sandbox': major
'@kubb/schema-json': major
'@kubb/studio': major
'kubb': major
'unplugin-kubb': major
---

Require Node.js 24.11 or later and ship every package as ESM only.

- Node.js 22, 23, and 25 no longer work.
- The `.cjs` builds are gone. A CommonJS file can still `require('kubb')`, since Node.js 24 loads ESM with `require`.
- To upgrade, move your project, CI, and Docker images to Node.js 24 or 26.

```diff [package.json]
- "engines": { "node": ">=22.22" }
+ "engines": { "node": "^24.11.0 || >=26.0.0" }
```
