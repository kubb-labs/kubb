---
'@kubb/core': minor
'@kubb/adapter-oas': minor
'@kubb/kit': minor
'unplugin-kubb': patch
---

Core parse result changes:

- `parse` returns `{ node, document, sources }`, so overlapping parses no longer overwrite each other. Read the AST from `.node`. Kubb still runs an adapter that returns a bare `InputNode`.
- Deprecate `adapter.document` and `adapter.sources`. Return them from `parse` instead.
- Add `driver.input` with the parsed `node` and its `sources`, and `sources` on `BuildOutput`.
- Deprecate `driver.inputNode`. Use `driver.input` instead. Removed in v6.
