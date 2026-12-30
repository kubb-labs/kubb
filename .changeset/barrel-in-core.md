---
'@kubb/core': major
'@kubb/plugin-barrel': major
'kubb': major
'unplugin-kubb': major
---

Kubb writes the barrel files itself, as an output step of `@kubb/core`.

- `output.barrel` on `defineConfig` and on each plugin works as before. No plugin is needed.
- `pluginBarrel()` from `@kubb/plugin-barrel` does nothing and is deprecated. Remove it from `plugins` and uninstall the package.
- A build started with `createKubb`, without `defineConfig`, now writes barrels too. Before, it wrote them only with `pluginBarrel()` in `plugins`.
- `defineConfig` no longer adds `pluginBarrel()` to `plugins`, and `kubb` and `unplugin-kubb` no longer depend on `@kubb/plugin-barrel`.
- `BarrelType`, `BarrelConfig`, and `PluginBarrelConfig` are exported from `@kubb/core`.
- `Kubb.ConfigOptionsRegistry` and `Kubb.PluginOptionsRegistry` are removed. `output.barrel` is part of the config and plugin types.
