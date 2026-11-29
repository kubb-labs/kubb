---
'@kubb/core': minor
'@kubb/kit': minor
'@kubb/adapter-oas': minor
'@kubb/mcp': patch
'@kubb/studio': patch
---

Add a `security` option to `kubb.config.ts` that sets which local files and hosts Kubb may read, per kind of run.

- Refuse secret files such as `.env`, keys, and `credentials.json` with `KUBB_ACCESS_REFUSED`, on a Kubb Studio agent and in the MCP server too.
- Add `createHarness` to `@kubb/core` and `@kubb/kit`, with a custom `Transport` in place of `nodeTransport`.
- Remove the `fileRefs` option of `createKubb`, `Kubb.generate`, and the adapter: pass a `harness` from `createHarness` instead.

```ts
export default defineConfig({
  security: {
    default: { net: { allow: ['specs.corp.internal'] } },
  },
})
```
