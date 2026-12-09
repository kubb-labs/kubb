---
'@kubb/cli': minor
---

`kubb init`, `kubb add`, and `kubb remove` read `requires` and `provides` from `kubb-extension.json`.

- `kubb init` reports when a chosen plugin requires a capability, such as `types`, that no chosen plugin provides with its default options. The message names the plugins that provide it.
- `kubb add` offers to add a plugin that provides the capability by default when no plugin in the config can provide it. It notes a plugin in the config that needs an option to provide it, and reports a capability that no plugin provides.
- `kubb add` adds a plugin that provides a capability before the plugins that require it, and `kubb remove` removes it after them.
- `kubb remove` refuses to remove the only plugin in the config that can provide a capability another plugin requires. The message names the capability.
