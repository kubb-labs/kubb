---
'@kubb/kit': minor
---

`getResolver(name)` throws `KUBB_PLUGIN_NOT_FOUND` in a template or a hook after setup when no plugin in the config has that name and nothing provides it. It used to return a new default resolver for a typo or a missing plugin. `setResolver` now warns with `KUBB_PLUGIN_WARNING` when another plugin already read a default resolver for it, since that reader does not follow the new one.
