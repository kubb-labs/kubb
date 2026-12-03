---
'@kubb/adapter-oas': patch
---

Keep `not`, `contains` and `if`/`then`/`else` checks working with `emptySchemaType: 'void'` or `unknownType: 'void'`.

- Reads a subschema without a type inside `not`, `if`, `then`, `else`, `dependentSchemas` and `contains` as `unknown`, also behind a `$ref`.
- Keeps a boolean branch such as `then: false`, and `not: true`, which were dropped.
- Reads `minItems`, `maxItems`, `uniqueItems` and `contains` without a `type` as an array check inside a branch.

```diff
- z.void().refine((value) => !z.object({ deletedAt: z.void() }).safeParse(value).success)
+ z.unknown().refine((value) => !z.object({ deletedAt: z.unknown() }).safeParse(value).success)
```
