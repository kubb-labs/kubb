---
'@kubb/ast': minor
---

Add `ast.ref.getTarget(node)`, which gives the schema a ref points at, one step further. Reading `schema` from a ref node is deprecated. The field keeps working and is removed in v6.
