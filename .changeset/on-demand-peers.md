---
'@kubb/kit': minor
'@kubb/core': minor
---

`from()` now always points at a generated file. When a template asks another plugin for a schema or operation that the plugin's `include` rules leave out, the plugin generates it anyway.

- `exclude` still wins. Kubb never generates an excluded node, so its name gets no import, and Kubb reports the new `KUBB_PEER_EXCLUDED` warning.
- Adds the `kubb:plugin:visit:demand` visit hook. Kit uses it to generate the requested nodes.
