---
'@kubb/kit': minor
---

Resolver lookup errors:

- `getResolver(name)` throws `KUBB_PLUGIN_NOT_FOUND` when no plugin provides that name.
- `setResolver` warns with `KUBB_PLUGIN_WARNING` when another plugin already read the default resolver.
