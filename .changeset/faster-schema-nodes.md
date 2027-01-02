---
'@kubb/ast': patch
---

`createSchema` copies its input in one step, which makes `kubb generate` about 3% faster on a large spec with Bun.
