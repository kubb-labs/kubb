---
'@kubb/core': major
'@kubb/kit': major
'kubb': major
---

Remove `provides` from what the `setup` of a plugin returns. A plugin no longer offers a resolver under a shared name such as `types`.

- Kubb ignores a returned `provides`, so a plugin that also supports Kubb 5 can keep it.
- `ctx.from('types')` and `ctx.getResolver('types')` fail with `KUBB_PLUGIN_NOT_FOUND`, which names the plugin to update. Pass a plugin name, such as `ctx.from('plugin-ts')`.
- The type `ProvideName` and the global interface `Kubb.ProvideRegistry` are removed. Register a plugin in `Kubb.PluginRegistry`.
