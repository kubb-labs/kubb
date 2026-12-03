---
'@kubb/adapter-oas': patch
---

Keep `not` and `if`/`then`/`else` checks working with `emptySchemaType: 'void'` or `unknownType: 'void'`.

- Reads a subschema without a type inside `not`, `if`, `then`, `else` and `dependentSchemas` as `unknown`, so the generated check no longer rejects every value.

```diff
- z.void().refine((value) => !z.object({ deletedAt: z.void() }).safeParse(value).success)
+ z.unknown().refine((value) => !z.object({ deletedAt: z.unknown() }).safeParse(value).success)
```
