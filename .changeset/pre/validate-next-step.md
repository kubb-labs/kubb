---
'@kubb/cli': patch
---

Print the right next step when `kubb validate` cannot start.

```diff
- next: fix the spec, then run `kubb validate` again
+ next: fix the config, then run `kubb validate` again
```

- Without `@kubb/adapter-oas`, it says to install that package.
