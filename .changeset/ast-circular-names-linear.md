---
'@kubb/ast': patch
---

Find circular schemas with one strongly connected components pass, so `ast.graph.getCircularNames` stays linear on large specs. The result does not change.
