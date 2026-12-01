---
'@kubb/kit': minor
'@kubb/core': minor
---

`from()` now always points at a generated file. When a template asks another plugin for a schema or operation that the plugin's `include` rules leave out, the plugin generates it anyway.

- `exclude` still wins. Kubb never generates an excluded node, so its name gets no import, and Kubb reports the new `KUBB_PEER_EXCLUDED` warning.
- Adds the `kubb:plugin:visit:pending` visit hook. Kit uses it to generate the requested nodes.
- Fixes the import of a schema that takes its `override` from the schema that references it. `from()` now points at the folder that override writes it to.
