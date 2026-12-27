---
'@kubb/cli': patch
---

`kubb validate` warns when it finds a config that does not load. It still validates with `@kubb/adapter-oas`, but the config's adapter and `security` limits do not apply.
