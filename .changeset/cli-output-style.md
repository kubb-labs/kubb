---
'@kubb/core': patch
'@kubb/cli': patch
'@kubb/mcp': patch
---

`kubb_generate` and `kubb studio snapshot` print the change summary `kubb generate` prints, such as `3 modified · +11 −7`. `kubb_generate` reports progress per plugin, and a failed `kubb studio snapshot --json` prints its diagnostics as JSON.
