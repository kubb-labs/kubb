---
'@kubb/core': patch
---

Match the `why:` line of five diagnostics to what raises them.

- `KUBB_CONFIG_FAILED` names a `--config` path that does not exist.
- `KUBB_INPUT_UNREACHABLE` names the extension registry. A `$ref` URL that fails reports `KUBB_REF_NOT_FOUND`.
- `KUBB_DEPRECATED`, `KUBB_MODULE_NOT_FOUND` and `KUBB_REGISTRY_FAILED` describe their real trigger.
