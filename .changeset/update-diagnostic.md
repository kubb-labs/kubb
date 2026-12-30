---
'@kubb/core': major
---

Remove the update notice from the diagnostics. Only the CLI used it, and it still prints the notice.

- Remove `Diagnostics.update()`, `Diagnostics.isUpdate()`, the `UpdateDiagnostic` type, and `KUBB_UPDATE_AVAILABLE`.
- To upgrade, delete the code that checks for them.
