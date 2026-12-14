---
'@kubb/cli': patch
'@kubb/core': patch
---

Remove the `kubb self-update` command. Update Kubb with your own package manager instead.

```diff
- Update available: v5.40.0 → v5.41.5. Run kubb self-update to update.
+ Update available: v5.40.0 → v5.41.5. Update the kubb package, then run kubb update.
```
