---
'@kubb/adapter-oas': patch
---

Fix `Maximum call stack size exceeded` in 5.41.3 for a discriminated union whose member includes the same union, such as an `And` filter whose `matches` lists every filter. In `preserve` mode, a member that refers back to a definition that is still being read keeps its schema as written.
