---
'@kubb/adapter-oas': patch
---

Close a `prefixItems` tuple when `maxItems` is no larger than its length. The tuple node gets no `rest` and keeps only the first `maxItems` items, so plugins such as `@kubb/plugin-zod` and `@kubb/plugin-valibot` print a closed tuple like the TypeScript type.

```diff
- export const coordinateSchema = z.tuple([z.number(), z.number()], z.unknown())
+ export const coordinateSchema = z.tuple([z.number(), z.number()])
```
