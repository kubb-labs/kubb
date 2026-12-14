---
'@kubb/cli': patch
---

Make `kubb add` add only the ids you pass, and warn about a required plugin the config lacks instead of adding it.

```diff
- kubb add plugin-zod             # also added plugin-ts
+ kubb add plugin-ts plugin-zod   # name both
```
