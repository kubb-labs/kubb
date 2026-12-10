---
'@kubb/adapter-oas': patch
---

A discriminated union member whose schema already pins its mapped value no longer resolves to `never` in `preserve` mode.

```diff
- export type Result = Card & { contentType: 'card' } | Tag & { contentType: 'tag' }
+ export type Result = Card | Tag
```
