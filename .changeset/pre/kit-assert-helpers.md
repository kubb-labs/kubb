---
'@kubb/core': major
'@kubb/kit': major
---

Remove four helpers from `kubb/kit`: `assertPluginOption`, `assertValidConfig`, `assertTree`, and `snapshotTree`. No official plugin uses them.

- To refuse an option value in a plugin, throw a `Diagnostics.Error` with the code `KUBB_INVALID_PLUGIN_OPTIONS`.
- `Diagnostics.code.invalidTree` is removed too, because only `assertTree` reported `KUBB_INVALID_TREE`.
