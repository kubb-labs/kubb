---
'@kubb/mcp': minor
---

`kubb_validate` and `kubb_generate` refuse a git `inputPath` and a local one outside the working directory, and fetch the spec and its `$ref` URLs from public hosts only.
