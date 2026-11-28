---
'@kubb/core': minor
'@kubb/adapter-oas': minor
'@kubb/studio': patch
---

Add `createPublicFetch`, a `fetch` that only reaches public addresses and does not use HTTP_PROXY or HTTPS_PROXY, and a `fetch` option on `createKubb`, `Kubb.generate`, and the adapter's `parse` and `validate`. With `fileRefs` set, `$ref` URLs use the public-only fetch, and a token refresh during a sandbox or managed Studio generation no longer fails.
