---
'unplugin-kubb': patch
'@kubb/adapter-oas': patch
---

Three files in the `dist` folder of `unplugin-kubb` and one in `@kubb/adapter-oas` have kebab-case names. No export of `package.json` changes.

- `unplugin-kubb`: `generateModule`, `stripTypes`, and `unpluginFactory` are now `generate-module`, `strip-types`, and `unplugin-factory`.
- `@kubb/adapter-oas`: `validateWorker.js` is now `validate-worker.js`.

This only matters when you import a file by its path inside `dist`.
