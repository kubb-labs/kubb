---
'@kubb/core': minor
'@kubb/cli': patch
'@kubb/studio': minor
---

Clearer build failures and reports:

- A throwing plugin listener fails only that plugin, with `KUBB_PLUGIN_FAILED`.
- Reporters from `createReporter` get `reset`, so aborted runs never leak into the next report.
- Known CLI and Studio errors report their own diagnostic code instead of `KUBB_UNKNOWN`.
