---
'@kubb/core': major
'kubb': major
'unplugin-kubb': major
---

Kubb writes the barrel files itself, as an output step of `@kubb/core`. `@kubb/plugin-barrel` is removed.

- `output.barrel` on `defineConfig` and on each plugin works as before. No plugin is needed.
- `@kubb/plugin-barrel` has no v6 release. Kubb skips a `pluginBarrel()` of Kubb 5 in `plugins`, so one config works on Kubb 5 and Kubb 6. Once you are on Kubb 6, remove it and uninstall the package.
- A generation started with `createKubb` from `@kubb/core`, without `defineConfig`, now writes barrels too. Before, it wrote them only with `pluginBarrel()` in `plugins`.
- `defineConfig` no longer adds `pluginBarrel()` to `plugins`, and `kubb` and `unplugin-kubb` no longer depend on `@kubb/plugin-barrel`.
- `BarrelType`, `BarrelConfig`, and `PluginBarrelConfig` are exported from `@kubb/core`.
- `Kubb.ConfigOptionsRegistry` and `Kubb.PluginOptionsRegistry` are removed. `output.barrel` is part of the config and plugin types.
