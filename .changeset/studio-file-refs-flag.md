---
'@kubb/cli': minor
'@kubb/studio': minor
---

Remove `--allow-file-refs` from `kubb studio`: the `agent` set of `security` now sets what a `$ref` may read.

- Drop `allowFileRefs` from the permissions an agent reports to Kubb Studio.

```diff
- npx kubb studio connect --allow-file-refs
+ // kubb.config.ts
+ security: { agent: { read: ['../shared-schemas'], net: { allow: ['specs.corp.internal'] } } }
```
