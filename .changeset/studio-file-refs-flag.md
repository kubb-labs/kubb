---
'@kubb/cli': minor
'@kubb/studio': minor
---

Remove `--allow-file-refs` from `kubb studio`: `security` in the config now sets what a `$ref` may read.

- Drop `allowFileRefs` from the permissions an agent reports to Kubb Studio.

```diff
- npx kubb studio connect --allow-file-refs
+ // kubb.config.ts
+ security: { read: { allow: ['../shared-schemas'] }, net: { allow: ['specs.corp.internal'] } }
```
