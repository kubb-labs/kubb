---
'@kubb/core': major
'@kubb/kit': major
'@kubb/cli': major
---

Remove `provides` and `requires` from `kubb-extension.json`, and the `ExtensionManifestCapability` type.

- Kubb ignores both fields in an existing manifest. Use `dependencies` for a plugin that must be in the config.
- `kubb init` and `kubb add` no longer check for a plugin that provides `types`. Without one, `kubb generate` fails. The official client, query, and MCP plugins name the plugins to add, and a custom plugin that calls `ctx.from('types')` reports that `types` is missing.
- `provides` in the parts a plugin returns from `setup` still works.
