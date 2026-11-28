---
'@kubb/core': minor
'@kubb/adapter-oas': minor
'@kubb/studio': patch
---

Add `createPublicFetch` to `@kubb/core`, and pass a `fetch` to one build instead of replacing the global `fetch`.

- `createPublicFetch` returns a `fetch` that only reaches public addresses. It checks the address each connection uses, so a host name cannot switch to a private address after the check. It checks every redirect, refuses a redirect from `https` to `http`, and closes the connection when a body passes 50 MB. It connects directly and does not use HTTP_PROXY or HTTPS_PROXY.
- `createKubb`, `Kubb.generate`, and the adapter's `parse` and `validate` take a `fetch` option. `@kubb/adapter-oas` reads a URL input and every `$ref` URL through it.
- With `fileRefs` set and no `fetch`, `@kubb/adapter-oas` reads `$ref` URLs through `createPublicFetch`. A redirect to a public host is followed, and a redirect to a host that is not public is refused.
- A sandbox or managed Kubb Studio agent passes a public-only `fetch` to its generation and no longer swaps the global `fetch`. A token refresh during a generation no longer fails with `This agent only sends GET requests`.
