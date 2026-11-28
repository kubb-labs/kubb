---
'@kubb/core': patch
---

Fail with `KUBB_INVALID_PLUGIN_OPTIONS` when an `include`, `exclude`, or `override` string pattern is not a valid regular expression, such as `'('`. The message names the plugin and the filter. Before, a raw `SyntaxError` surfaced in the middle of the walk.

- An `include`, `exclude`, or `override` entry that is not a filter object, such as a string, fails the same way instead of with a `TypeError`.
