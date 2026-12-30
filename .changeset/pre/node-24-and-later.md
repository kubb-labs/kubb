---
'@kubb/adapter-oas': patch
'@kubb/ast': patch
'@kubb/build': patch
'@kubb/cli': patch
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/plugin-barrel': patch
'@kubb/renderer-jsx': patch
'@kubb/schema-json': patch
'@kubb/studio': patch
'kubb': patch
'unplugin-kubb': patch
---

Run on every Node.js version from 24 on. Kubb stopped on Node.js 25, and on 24.0 to 24.10.

```diff [package.json]
- "engines": { "node": "^24.11.0 || >=26.0.0" }
+ "engines": { "node": ">=24" }
```
