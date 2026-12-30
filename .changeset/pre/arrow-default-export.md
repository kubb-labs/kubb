---
'@kubb/core': patch
---

Print valid TypeScript for `<Function.Arrow export default>`.

```diff
- export default const double = (n: number) => n * 2
+ const double = (n: number) => n * 2
+ export default double
```
