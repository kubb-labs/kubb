---
'@kubb/ast': patch
---

Make `ast.json.parse` check that `input` is an `Input` node with `schemas` and `operations` arrays, and that every target is an object. A truncated or hand-edited file now throws `Cannot read this AST JSON` instead of failing later inside a plugin.
