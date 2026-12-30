---
'@kubb/core': major
'@kubb/kit': major
---

Remove `isAggregation` from the argument of a `banner` or `footer` function. It was always `false`, so check `isBarrel`, `filePath`, or `baseName`.
