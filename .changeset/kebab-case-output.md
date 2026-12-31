---
'unplugin-kubb': patch
'@kubb/adapter-oas': patch
---

Three internal files are gone from the `dist` folder of `unplugin-kubb`, and one file in `@kubb/adapter-oas` has a kebab-case name. No export of `package.json` changes.

- `unplugin-kubb`: `generateModule`, `stripTypes`, and `unpluginFactory` no longer have a file of their own. Import `generateModule` and `unpluginFactory` from `unplugin-kubb`. `stripTypes` was never public.
- `@kubb/adapter-oas`: `validateWorker.js` is now `validate-worker.js`.

This only matters when you import a file by its path inside `dist`.
