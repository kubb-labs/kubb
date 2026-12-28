---
'@kubb/adapter-oas': patch
---

Read the discriminator values of a member when two of its `oneOf` alternatives share a nested schema.

```diff
- Nested & { petType: 'cat' | 'dog' }
+ Nested
```
