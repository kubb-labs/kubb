---
'@kubb/core': patch
---

Fail with `KUBB_INVALID_PLUGIN_OPTIONS` when an `include`, `exclude`, or `override` string pattern is not a valid regular expression, such as `'('`. The message names the plugin and the filter. Before, a raw `SyntaxError` surfaced in the middle of the walk.
