---
'@kubb/adapter-oas': patch
'@kubb/core': patch
'@kubb/kit': patch
---

Name casing is about three times faster. `camelCase` and `pascalCase` now read ASCII text in one pass, and the names they return are the same. Generation of the GitHub REST API spec takes about 0.2 s less.
