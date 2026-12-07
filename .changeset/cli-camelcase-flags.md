---
'@kubb/cli': minor
---

Remove the old camelCase flag spellings, which only printed a deprecation warning.

```diff
- kubb studio run --allowWrite --logLevel verbose
+ kubb studio run --allow-write --log-level verbose
- kubb update --check
+ kubb update --dry-run
```
