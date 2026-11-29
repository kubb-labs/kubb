---
'@kubb/core': minor
'@kubb/adapter-oas': minor
'@kubb/mcp': patch
'@kubb/studio': patch
---

Add a `security` option to `kubb.config.ts` that sets which local files and hosts a `$ref` may read, per kind of run.

- `createKubb`, `Kubb.generate`, and the adapter's `parse` and `validate` take a `harness`. The `fileRefs` option is removed: pass a `harness` from `createHarness` instead.
- A `$ref` to a secret file, such as `.env`, a key, or `credentials.json`, is refused on a Kubb Studio agent and in the MCP server.
- A refused file or host reports `KUBB_REF_REFUSED`, where it reported `KUBB_REF_NOT_FOUND` or `KUBB_INPUT_UNREACHABLE` before.

```ts
export default defineConfig({
  security: {
    default: { net: { allow: ['specs.corp.internal'] } },
  },
})
```
