---
'@kubb/core': patch
---

Validate plugin options before using them, and warn when a spec reads a secret file without `security`.

- A `variants` entry named `default`, given as an array, or with a `type: 'variant'` filter fails with `KUBB_INVALID_PLUGIN_OPTIONS`.
- `safeBuild()` returns a setup failure as a diagnostic instead of rejecting.
- Exports `resolveHarness`.
