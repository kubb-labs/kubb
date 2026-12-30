---
'@kubb/core': major
'@kubb/kit': major
'@kubb/cli': major
---

Remove the `security` option. Kubb reads the files and URLs a `$ref` names, also on a Kubb Studio runner.

- Refuse a `$ref` in a git `input` that points at a local file outside its repository.
- Install extensions from `kubb.dev` only, and ignore `KUBB_REGISTRY`.
- To upgrade, remove `security` from the config. v6 ignores it, so a file or host it refused is then read. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#security).

```diff [kubb.config.ts]
- security: { read: { allow: ['../shared-schemas'] } },
```
