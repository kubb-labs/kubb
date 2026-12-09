---
'@kubb/cli': minor
---

`kubb init` and `kubb add` read `requires` and `provides` from `kubb-extension.json`.

- `kubb init` stops when a chosen plugin requires a capability, such as `types`, that no chosen plugin provides with its default options. The message names the plugins that provide it.
- `kubb add` offers to add a plugin that provides the capability by default when no plugin in the config can provide it.
- Plugins that provide a capability come before the plugins that require it in the config.
