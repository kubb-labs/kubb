---
'@kubb/cli': patch
---

Remove the deprecated `--allow-install`, `--allow-save-input`, and `--allow-read-ast` flags from `kubb studio`.

```diff
- kubb studio --allow-install --allow-save-input --allow-read-ast
+ kubb studio --allow-add --allow-input-edit --allow-read-input
```
