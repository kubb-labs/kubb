---
'@kubb/kit': patch
'@kubb/adapter-oas': patch
---

Keep `if`/`then`/`else`, `dependentRequired` and `dependentSchemas` of an inline `allOf` member in the schema a `$ref` resolves to.

- Keeps `additionalProperties`, `patternProperties`, `propertyNames`, `minProperties`, `maxProperties` and `nullable` of such a member too.
- Reads `if`/`then`/`else` next to `allOf` and `properties` once, where the same check ran twice.

```diff
- export const petSchema = z.discriminatedUnion('kind', [
-   catSchema.extend({ kind: z.enum(['cat']) }),
+ export const petSchema = z.union([
+   catSchema.and(z.object({ kind: z.enum(['cat']) })),
```
