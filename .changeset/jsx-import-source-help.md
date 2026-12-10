---
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/renderer-jsx': patch
---

The `KUBB_RENDER_FAILED` help says to set `jsxImportSource` to `kubb/jsx`, the entry the docs use, or to `@kubb/renderer-jsx` without the `kubb` package. The `KUBB_DEPRECATED` cause names schemas only, since operations are never reported.

Doc comments state the real defaults: `root` is the config file's folder, or the folder above `.config/` or `configs/`, and `process.cwd()` for `createKubb` without a config file. A resolver's `file.path` resolves against the root output directory, not the project root.
