---
'@kubb/kit': patch
'@kubb/cli': patch
---

Hide the query string and password of a spec URL in the `'full'` banner and the `kubb generate` output.

```diff
- * Source: openapi.yaml?token=abc
+ * Source: openapi.yaml
```
