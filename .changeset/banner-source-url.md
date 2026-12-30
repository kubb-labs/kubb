---
'@kubb/kit': patch
'@kubb/cli': patch
'@kubb/studio': patch
---

Hide the query string and password of a spec URL in the `'full'` banner and the terminal output.

```diff
- * Source: openapi.yaml?token=abc
+ * Source: openapi.yaml
```
