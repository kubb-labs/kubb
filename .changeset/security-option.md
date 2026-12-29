---
'@kubb/core': major
'@kubb/kit': major
'@kubb/cli': major
'@kubb/studio': patch
'@kubb/build': patch
'unplugin-kubb': patch
---

Remove the `security` option. Only a Kubb Studio runner limits which files and hosts a `$ref` may read.

- Remove `createHarness`, `defaultSecurity`, `nodeTransport`, `isPublicAddress`, and the `Security` and `Transport` types. `Harness` is now only a type, for the object you pass to `createKubb(config, { harness })`.
- Apply the runner's rules to a build that Studio starts, as to a generation. A hosted runner also fetches the git `input` of a build from public addresses only.
- To upgrade, remove `security` from the config, or v6 stops with `KUBB_INVALID_CONFIG`. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#security).

```diff [kubb.config.ts]
  export default defineConfig({
    input: './openapi.yaml',
-   security: { read: { allow: ['../shared-schemas'] } },
  })
```
