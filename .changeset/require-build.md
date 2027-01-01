---
'@kubb/core': patch
'@kubb/cli': patch
---

Fix the CommonJS build. With `require('@kubb/core')`, every `generate()` reported `pretty_ms.default is not a function`, and `run()` from `require('@kubb/cli')` failed the same way. Kubb now formats durations itself, so `pretty-ms` is no longer installed.
