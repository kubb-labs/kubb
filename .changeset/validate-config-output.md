---
'@kubb/core': minor
'@kubb/cli': patch
---

Fail with `KUBB_INVALID_CONFIG` when a config has no `output.path`, or when `output.format` or `output.lint` names a tool Kubb does not know.

- Before, a typo such as `format: 'prettierr'` in a JavaScript config skipped the pass without a warning, and a missing `output.path` crashed as `KUBB_UNKNOWN`.
- `kubb generate` reports the code as well: `generate()` checks the config before `kubb:generation:start`, and `Kubb.isUpToDate` treats an invalid config as out of date.
