---
'@kubb/studio': patch
'kubb': patch
---

`npm i kubb` and `npx kubb init` work again on npm 10, which failed with "Cannot read properties of null (reading 'edgesOut')".

- Drop the optional `tsdown` peer. Snapshots build with the project's `tsdown` or the one on PATH.
