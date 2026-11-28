---
'@kubb/core': minor
'@kubb/adapter-oas': minor
'@kubb/studio': patch
---

Add a `fetch` option to `createKubb`, `Kubb.generate`, and the adapter's `parse` and `validate`. With `fileRefs` set, `$ref` URLs use a fetch that only reaches public addresses and does not use HTTP_PROXY or HTTPS_PROXY, and a token refresh during a sandbox or managed Studio generation no longer fails.
