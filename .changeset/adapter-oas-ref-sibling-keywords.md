---
'@kubb/adapter-oas': patch
---

Keep `format`, length, range and item-count keywords next to a `$ref`, or next to a one-member `allOf` around one, when the target is a plain string, number or array schema. The keywords merge into the target, as they already do for a component that is a `$ref` with keywords, so plugins such as `@kubb/plugin-zod` print them instead of dropping them.

```diff
- name: textSchema.optional(),
+ name: z.string().max(10).regex(/^[a-z]+$/).optional(),
```
