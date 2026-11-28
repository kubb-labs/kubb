---
'@kubb/mcp': minor
---

`kubb_validate`, `kubb_generate`, and `kubb_init` refuse a git `inputPath` and a local one outside the working directory. The first two fetch the spec and its `$ref` URLs from public hosts only.
