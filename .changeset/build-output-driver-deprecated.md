---
'@kubb/core': patch
---

Deprecate `BuildOutput.driver`. The build disposes it before `safeBuild` returns, so only its `plugins` and `config` keep their values.

- Read `files`, `input`, and `storage` from the same result instead. Kubb v6 removes the field.
