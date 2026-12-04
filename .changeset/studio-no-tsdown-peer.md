---
'@kubb/studio': patch
'kubb': patch
---

`npm i kubb` and `npx kubb init` no longer fail with "Cannot read properties of null (reading 'edgesOut')". `@kubb/studio` dropped its optional `tsdown` peer dependency, whose own peers npm 10 cannot resolve. Snapshots still build with the project's `tsdown` or the one on PATH.
