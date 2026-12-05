---
'@kubb/core': minor
'@kubb/cli': minor
'@kubb/studio': minor
'kubb': minor
---

`kubb add`, `kubb init`, and `kubb update` install the libraries a plugin's generated code imports, such as `zod`.

- `kubb-extension.json` takes an optional `runtimeDependencies`: each npm package the generated code imports, with its semver range.
- Each command installs the ones the project lacks as `dependencies` after the plugins, and warns when an installed version is outside a range.
- When that install fails, or with `kubb add --no-install`, the plugins stay configured and Kubb names the libraries to add. Studio still reports the extension as installed or updated.

```diff
  {
    "name": "plugin-zod",
+   "runtimeDependencies": { "zod": "^4.0.0" }
  }
```
