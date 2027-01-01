---
'@kubb/schema-json': patch
---

Fix `Maximum call stack size exceeded` on a spec where many schemas refer to one another in a long chain, such as 1,000 schemas that each hold a `$ref` to the next. The parser now parses the targets of such a chain deepest first, so a chain of any length generates.
