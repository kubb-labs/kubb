---
'@kubb/ast': patch
---

Document how to copy an import or export node: spread one that `createImport` or `createExport` made, or leave out `name` and `isTypeOnly` from a JSON or `structuredClone` copy. Also document the `parent` option of `transform` and `collect`.
