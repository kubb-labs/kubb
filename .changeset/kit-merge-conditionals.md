---
'@kubb/kit': patch
---

Keep the `if`/`then`/`else` conditionals of an `allOf` member that merges with other inline objects behind a `$ref`.

```diff
- export const petSchema = z.discriminatedUnion('kind', [
-   catSchema.extend({ kind: z.enum(['cat']) }),
+ export const petSchema = z.union([
+   catSchema.and(z.object({ kind: z.enum(['cat']) })),
```
