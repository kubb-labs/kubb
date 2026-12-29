---
'@kubb/core': major
'@kubb/kit': major
'@kubb/cli': major
'@kubb/studio': patch
'@kubb/build': patch
---

Remove the `security` option and the harness. Kubb reads the files and URLs a `$ref` names, also on a Kubb Studio runner.

- Refuse a `$ref` in a git `input` that points at a local file outside its repository, with `KUBB_ACCESS_REFUSED`. A URL `input` still reads no local file.
- Remove `createHarness`, `Harness`, `defaultSecurity`, `nodeTransport`, `isPublicAddress`, and the `Security` and `Transport` types.
- Add the `git` option to `createKubb`. `publicOnly` fetches a git `input` from public addresses only, and a hosted runner sets it for generations and builds.
- Install extensions only from the registry at `kubb.dev`. A custom registry is no longer supported.
- To upgrade, remove `security` from the config. v6 ignores it, so a file or host it refused is then read. See the [v5 to v6 guide](https://kubb.dev/docs/6.x/migrate/from-v5#security).

```diff [kubb.config.ts]
  export default defineConfig({
    input: './openapi.yaml',
-   security: { read: { allow: ['../shared-schemas'] } },
  })
```
