---
'@kubb/core': minor
---

Add `createFileChangeTracker`, which counts what each generation adds, modifies, and deletes in its output, with the lines each file gains and loses, from the generation's hooks. The comparison helpers it uses, such as `diffFile`, `diffOutput`, and `tallyChange`, are exported too. The Kubb CLI now counts its change summary with them, so `@kubb/mcp` can report the same summary.
