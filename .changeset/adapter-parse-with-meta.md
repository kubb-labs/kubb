---
'@kubb/core': minor
'@kubb/adapter-oas': minor
'@kubb/kit': minor
'unplugin-kubb': patch
---

Return the document and sources of each parse from that parse call, so two overlapping parses on one adapter instance no longer overwrite each other.

- `@kubb/core`: an adapter can set `parseWithMeta(source, options)`, which returns `{ input, document, sources }`. Kubb calls it instead of `parse` when it is set, and `kubb-lock.json` records the sources of this build's own parse. `BuildOutput.sources` lists them. `adapter.document` and `adapter.sources` still work but are deprecated and follow the last parse. Kubb v6 removes them.
- `@kubb/adapter-oas`: `adapterOas()` sets `parseWithMeta`.
- `@kubb/kit`: exports the `AdapterParseResult` type.
- `unplugin-kubb`: reads the sources of its own build.
