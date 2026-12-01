---
'@kubb/kit': minor
'@kubb/core': minor
---

A name from `from()` now always has a file behind it: when a template asks another plugin for a schema or operation that plugin's `include` rules leave out, that plugin writes it after the walk.

- Keeps `exclude` as it is. An excluded node stays unwritten, its name gets no import, and Kubb reports the new `KUBB_PEER_EXCLUDED` warning.
- Adds the `kubb:plugin:visit:demand` visit hook, which kit uses to write the requested nodes.
