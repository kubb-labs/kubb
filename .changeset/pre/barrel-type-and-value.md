---
'@kubb/plugin-barrel': patch
---

Accept a file that exports a type and a value with the same name. It failed with `KUBB_BARREL_DUPLICATE_EXPORT` before.

- The `named` barrel re-exports the name once, which carries both.

```ts
export { Pet } from './pet.ts'
```
