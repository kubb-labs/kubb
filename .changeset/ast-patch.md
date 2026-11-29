---
'@kubb/ast': patch
---

AST fixes and docs:

- `ast.json.parse` throws `Cannot read this AST JSON` for a truncated or edited file.
- Document how to copy import and export nodes, and the `parent` option of `transform` and `collect`.
