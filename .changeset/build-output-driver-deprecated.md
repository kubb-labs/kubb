---
'@kubb/core': patch
---

Deprecate `BuildOutput.driver`, which is already disposed when the build returns. Read `files`, `input`, and `storage` from the same result instead.
