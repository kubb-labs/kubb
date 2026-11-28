---
'@kubb/kit': minor
---

`getResolver(name)` in a template or a later hook throws `KUBB_PLUGIN_NOT_FOUND` when no plugin has that name and nothing provides it. `setResolver` warns with `KUBB_PLUGIN_WARNING` when another plugin's setup already read the default resolver.
