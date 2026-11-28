---
'@kubb/mcp': minor
---

`kubb_validate`, `kubb_generate`, and `kubb_init` refuse a git `inputPath` and a local one outside the working directory. They fetch the spec and its `$ref` URLs from public hosts only, and `kubb_init` checks an existing spec this way before it writes the config.
