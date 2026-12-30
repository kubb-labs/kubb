---
'kubb': patch
---

Report `KUBB_INVALID_CONFIG` for a `defineConfig()` that gets no config object.

- `defineConfig(() => undefined)` and `defineConfig([null])` failed with `KUBB_CONFIG_FAILED` and a `TypeError`.
