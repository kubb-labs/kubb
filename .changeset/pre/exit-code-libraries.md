---
'@kubb/cli': minor
---

Exit with code `3` when an extension is installed but one of its runtime libraries is not.

- `kubb add`, `kubb update`, and `kubb init` used code `1`, the same as for a failed install.
