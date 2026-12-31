---
'@kubb/core': patch
'@kubb/cli': patch
'@kubb/studio': patch
unplugin-kubb: patch
---

`@kubb/core` no longer depends on `jiti`. Only `@kubb/cli`, `@kubb/studio`, and `unplugin-kubb`, which load a `kubb.config.ts`, install it. This takes about 1.7 MB off an install of `@kubb/core`, `@kubb/adapter-oas`, `@kubb/kit`, `@kubb/schema-json`, or `@kubb/build` without `kubb`.
