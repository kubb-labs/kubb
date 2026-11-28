---
'@kubb/adapter-oas': patch
---

Treat a spec `format` named after an `Object.prototype` member, such as `constructor` or `toString`, as an unsupported format. Before, it put a function in the AST node's `type`.
