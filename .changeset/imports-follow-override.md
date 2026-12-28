---
'@kubb/kit': minor
---

Import a schema from the file an `override` writes it to, also in other plugins.

- Add `ctx.from(plugin).options(node)`, which returns the options a plugin writes a schema or operation with.
- `ctx.from()`, `ctx.file()` and `resolver.imports()` follow a moved schema without a change in your plugin.

```diff
  // pluginZod({ override: [{ type: 'schemaName', pattern: '^Pet$', options: { output: { path: 'moved' } } }] })
- import { petSchema } from './petSchema'
+ import { petSchema } from '../moved/petSchema'
```
