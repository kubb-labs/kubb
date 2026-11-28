---
'@kubb/core': patch
---

Keep the `file` and `html` reporters quiet at the `silent` log level, like the `cli` reporter. They still write their report, but no longer print its path.
