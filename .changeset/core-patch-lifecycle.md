---
'@kubb/core': patch
'@kubb/cli': patch
'@kubb/studio': patch
---

Core build and lockfile fixes:

- `kubb.config.ts` and `kubb-lock.json` are no longer truncated by a crash or full disk.
- `kubb:setup:end` and `kubb:hooks:end` now fire when setup fails or a run aborts.
- `fsStorage` keys and git inputs read the working directory and environment from `host`.
- `kubb-lock.json` is read through the config's storage.
- `output.postGenerate` keeps a quoted argument such as `--flag="a b"` as one argument.
- The `file` and `html` reporters print nothing at the `silent` log level.
