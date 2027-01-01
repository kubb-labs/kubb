---
'@kubb/ast': major
---

Export the values of `@kubb/ast` only on `ast`. Plugins that import `ast` from `kubb/kit` need no change.

```diff
- import { factory } from '@kubb/ast'
+ import { ast } from 'kubb/kit'

- factory.createFile(file)
+ ast.factory.createFile(file)
```
