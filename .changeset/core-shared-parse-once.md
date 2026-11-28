---
'@kubb/core': patch
---

Parse each spec once for a `defineConfig([...])` array with `shared`. The build now uses the spec that shared schema detection already parsed, so a URL or git input can no longer change between the two parses. A config whose adapter instance another config also uses still parses again in its build.
