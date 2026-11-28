---
'@kubb/core': minor
---

Fail with `KUBB_INVALID_CONFIG` when a config has no `output.path`, or when `output.format` or `output.lint` names a tool Kubb does not know.

- Before, a typo such as `format: 'prettierr'` in a JavaScript config skipped the pass without a warning, and a missing `output.path` crashed as `KUBB_UNKNOWN`.
