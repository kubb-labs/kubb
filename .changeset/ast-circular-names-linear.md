---
'@kubb/ast': patch
---

Find circular schemas in linear time, so `ast.graph.getCircularNames` stays linear on large specs. The result does not change.
