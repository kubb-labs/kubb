---
'@kubb/core': patch
---

`kubb-lock.json` no longer changes when an unrelated dependency is updated. Its `inputs` hash now covers only Kubb, its plugins and adapters, and the formatter or linter set in `output.format` and `output.lint`. The first run after this update writes a new hash once.
