---
'@kubb/cli': patch
'@kubb/mcp': patch
'unplugin-kubb': patch
---

Fail with `KUBB_INVALID_CONFIG`, naming the file, when a Kubb config exports something other than a config object or a non-empty array of them.

- Before, a function config that returned `null`, `undefined` or a string loaded as an empty config.
