---
'@kubb/studio': patch
---

Print `Expires never` for a build that Kubb Studio keeps, such as a release.

```diff
-  Expires 9999-12-31
+  Expires never
```
