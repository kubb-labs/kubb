---
'@kubb/core': minor
'@kubb/cli': minor
'@kubb/studio': minor
'kubb': minor
---

`kubb add` and `kubb init` install the libraries a plugin's generated code imports, such as `zod`, when the project lacks them.

- `kubb-extension.json` takes an optional `runtimeDependencies`: each npm package the generated code imports, with its semver range.
- Both install them as `dependencies` after the plugins, show them on a `Runtime` line before asking, and warn when an installed version is outside a range.
- When the library install fails, or with `kubb add --no-install`, the plugin is still configured, and Kubb names the libraries to add. Studio reports the plugin as installed.

```diff
  {
    "name": "plugin-zod",
+   "runtimeDependencies": { "zod": "^4.0.0" }
  }
```
