---
'@kubb/core': patch
---

Keep the files in `shared.path` when one of the specs that share it fails to parse. Before, `output.clean` emptied the directory, and the output of the failing config imported files that no longer existed.
