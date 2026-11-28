---
'@kubb/ast': patch
---

Document how to copy an import or export node: a spread keeps the derived fields only of a node made from `names`, so leave out `name` and `isTypeOnly` from any other node before you pass new `names`. Also document the `parent` option of `transform` and `collect`.
