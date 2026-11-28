---
'@kubb/core': minor
'@kubb/studio': patch
---

Add `createPublicFetch` to `@kubb/core`, a `fetch` that only reaches public addresses. It checks the address each connection uses, so a host name cannot switch to a private address between a check and the request. `@kubb/studio` now uses it for sandbox and managed agents.

- A request fails after 60 seconds in total, or after 30 seconds without data, so a host that trickles its body no longer holds a generation.
- A body over 50 MB fails and closes the connection to the host.
- A redirect from `https` to `http` fails.
