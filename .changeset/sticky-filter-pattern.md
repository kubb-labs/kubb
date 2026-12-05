---
'@kubb/kit': patch
---

A sticky `RegExp` in `include`, `exclude`, or `override`, such as `/pets/y`, now matches on every call. Before, it matched once and then failed, because it kept its `lastIndex` between calls.
