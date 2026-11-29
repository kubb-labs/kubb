---
'@kubb/core': patch
---

A `defineConfig([...])` array with `shared` parses each spec once, unless several configs use one adapter instance, so a URL or git input cannot change between shared schema detection and the build. Detection is faster on long chains of refs.
