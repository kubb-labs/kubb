---
'@kubb/kit': patch
---

Name schema files with the resolver's `file.name` when checking whether an operation file needs the `Operation` suffix. A resolver with a custom `file.name` now gets the suffix only on a real clash.
