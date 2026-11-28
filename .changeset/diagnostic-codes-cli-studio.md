---
'@kubb/core': minor
'@kubb/cli': patch
'@kubb/studio': minor
---

Known CLI and Studio errors report their own diagnostic code instead of `KUBB_UNKNOWN`, such as `KUBB_CONFIG_NOT_FOUND`, `KUBB_INVALID_ARGUMENT`, `KUBB_STUDIO_NOT_PAIRED`, and `KUBB_STUDIO_INCOMPATIBLE`. Each code has an entry with its fix in the diagnostics reference.
