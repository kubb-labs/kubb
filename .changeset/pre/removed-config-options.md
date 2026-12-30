---
'@kubb/core': patch
'@kubb/kit': patch
---

Stop with `KUBB_INVALID_CONFIG` for a config that still sets `security`, `parsers`, or `storage`, which Kubb 6 removed.

- Kubb ignored them before. Without `security`, it read files and hosts that Kubb 5 refused.

```diff
export default defineConfig({
  input: './petStore.yaml',
  output: { path: './src/gen' },
- security: { net: { public: false } },
})
```
