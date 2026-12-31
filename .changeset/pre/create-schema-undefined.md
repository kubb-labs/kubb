---
'@kubb/ast': patch
---

Treat `undefined` as not set in `ast.factory.createSchema`. Before, `primitive: undefined` and `properties: undefined` replaced the default value.
