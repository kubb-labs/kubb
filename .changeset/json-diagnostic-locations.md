---
'@kubb/adapter-oas': patch
---

Find the line of a diagnostic in a JSON spec without parsing the spec a second time with `js-yaml`. On a large spec this saves about 50 ms, and the locations stay the same.
