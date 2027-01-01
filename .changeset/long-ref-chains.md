---
'@kubb/schema-json': patch
---

Fix `Maximum call stack size exceeded` on a spec where many schemas refer to one another in a long chain, such as 1,000 schemas that each hold a `$ref` to the next.
