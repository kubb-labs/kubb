---
'@kubb/core': patch
---

Name the plugin or adapter when its factory is in the config without a call.

```diff
- plugins[0] is a function ("pluginName"), not a plugin.
+ plugins[0] is the factory of "plugin-zod", not a plugin.
```
