---
'@kubb/mcp': minor
---

`kubb_validate`, `kubb_generate`, and `kubb_init` refuse a git `inputPath` and a local one outside the working directory. `kubb_generate` also refuses a config whose own `input` is a git input or a path that leads outside the working directory. `kubb_generate` and `kubb_validate` read every spec, including the `input` a config names, from public hosts only and with `$ref` files inside the working directory, and `kubb_init` checks an existing spec this way before it writes the config.
