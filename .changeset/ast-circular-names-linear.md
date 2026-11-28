---
'@kubb/ast': patch
---

`ast.graph.getCircularNames` runs in linear time, so it stays fast on large specs.
