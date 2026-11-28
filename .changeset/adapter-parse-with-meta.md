---
'@kubb/core': minor
'@kubb/adapter-oas': minor
'@kubb/kit': minor
'unplugin-kubb': patch
---

Overlapping parses on one adapter no longer overwrite each other's document and sources. An adapter can set `parseWithMeta`, which returns `{ input, document, sources }` for one call, and `adapter.document` and `adapter.sources` are deprecated.
