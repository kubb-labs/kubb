---
'@kubb/cli': minor
'@kubb/core': patch
---

`kubb init`, `kubb add`, `kubb update`, and `kubb remove` take `--json`, which prints the outcome of each extension as one JSON document on stdout.

- The result is under `setup`, `addition`, `update`, or `removal`, with a `status`, the `outcomes`, and the `warnings` and `errors` the command logged.
- A prompt would break the JSON, so `--json` needs `--yes` or `--dry-run`, and `kubb init` needs `--yes`. Without them the command answers `confirmation_required`.
