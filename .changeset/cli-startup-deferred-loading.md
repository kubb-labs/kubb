---
'kubb': patch
'@kubb/cli': patch
---

`kubb generate` starts about 12 ms sooner on macOS, with the same output.

- Only `generate --watch`, `studio` and `mcp` name the process `Kubb`. Setting the title costs about 10 ms on macOS, so a one-shot command now shows up as `node` while it runs.
- The `--check` output check and its `diff` dependency load only with `--check` or `--diff`.
