---
'@kubb/cli': minor
'@kubb/core': minor
'@kubb/studio': minor
---

`kubb studio login` is now `kubb studio pair`, and `kubb studio logout` is now `kubb studio unpair`, so the CLI uses the same word as the Studio MCP tool and approval page.

```diff
- kubb studio login
+ kubb studio pair
- kubb studio logout
+ kubb studio unpair
```

- `login` and `logout` still work, so existing scripts keep running. Help output and docs show only `pair` and `unpair`.
