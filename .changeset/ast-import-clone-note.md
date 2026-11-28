---
'@kubb/ast': patch
---

Document that `createImport` and `createExport` need a node copied with object spread. A `JSON` or `structuredClone` copy keeps its old `name` over new `names` unless you leave out `name` and `isTypeOnly` first.
