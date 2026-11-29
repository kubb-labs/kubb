---
'@kubb/core': minor
'@kubb/adapter-oas': minor
'@kubb/kit': minor
'unplugin-kubb': patch
---

Core parse result changes:

- Add `parseWithMeta`, which returns `{ node, document, sources }` per parse, so overlapping parses no longer overwrite each other.
- Deprecate `adapter.document` and `adapter.sources`. Use `parseWithMeta` instead.
- Add `driver.input` with the parsed `node` and its `sources`, and `sources` on `BuildOutput`.
- Deprecate `driver.inputNode`. Use `driver.input` instead. Removed in v6.
