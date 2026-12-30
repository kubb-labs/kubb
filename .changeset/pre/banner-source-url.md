---
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/cli': patch
'@kubb/studio': patch
---

Hide the password and query string of a spec URL in errors, the terminal, and the `'full'` banner.

```diff
- * Source: openapi.yaml?token=abc
+ * Source: openapi.yaml
```
