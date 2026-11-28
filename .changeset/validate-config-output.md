---
'@kubb/core': minor
'@kubb/cli': patch
'@kubb/mcp': patch
'unplugin-kubb': patch
---

Fail with `KUBB_INVALID_CONFIG` when the config file exports no config object, a config has no `output.path`, or `output.format` or `output.lint` names an unknown tool.
