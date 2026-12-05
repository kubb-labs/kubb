---
'@kubb/core': minor
'@kubb/cli': minor
'@kubb/studio': minor
'kubb': minor
---

`kubb add` installs the libraries a plugin's generated code imports, such as `zod`, when the project lacks them.

- `kubb-extension.json` takes an optional `runtimeDependencies`: each npm package the generated code imports, with its semver range.
- `kubb add` installs them as `dependencies` after the plugins, shows them on a `Runtime` line in the preview, and warns when an installed version is outside a range.
- When the library install fails, or with `--no-install`, the plugin is still configured, and the summary names the libraries to add. Studio reports the plugin as installed.

```diff
  {
    "name": "plugin-zod",
+   "runtimeDependencies": { "zod": "^4.0.0" }
  }
```
