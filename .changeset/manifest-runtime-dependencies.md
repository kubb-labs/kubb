---
'@kubb/core': minor
'@kubb/cli': minor
'kubb': minor
---

`kubb add` installs the libraries a plugin's generated code imports, such as `zod`, when the project lacks them.

- `kubb-extension.json` takes an optional `runtimeDependencies`: each npm package the generated code imports, with its semver range.
- `kubb add` installs them as `dependencies` after the plugins, and shows them on a `Runtime` line in the preview.
- When that install fails, or with `--no-install`, the plugin is still configured and the summary names the libraries to add.

```diff
  {
    "name": "plugin-zod",
+   "runtimeDependencies": { "zod": "^4.0.0" }
  }
```
