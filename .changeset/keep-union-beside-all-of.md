---
'@kubb/adapter-oas': patch
---

Keep `oneOf` and `anyOf` next to `allOf`.

```diff
  { allOf: [Pet], oneOf: [Cat, Dog] }
- Pet
+ Pet & (Cat | Dog)
```
