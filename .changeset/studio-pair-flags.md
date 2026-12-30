---
'@kubb/studio': patch
---

Remove the flags of `kubb studio pair` that never had an effect: `--allow-*`, `--config` and `--attach`.

- `pair` takes `--url`, `--no-open` and `--log-level`, and refuses any other flag.
- Pass `--allow-*` to `kubb studio start` or `kubb studio run`, which grant the permissions.
