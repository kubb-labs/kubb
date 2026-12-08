---
'@kubb/core': minor
---

Export `formatFileRow`, which prints one changed file the way the plain summary does.

```ts
formatFileRow({ path: 'src/gen/pet.ts', status: 'modified', additions: 2, deletions: 1 })
// 'modified  src/gen/pet.ts  +2 -1'
```
