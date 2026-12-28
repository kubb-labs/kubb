---
'@kubb/ast': patch
---

Deprecate `GenericOperationNode`, and `createOperation` without `method` and `path`. Both still work and are removed in v6, where every operation has a method and a path.
