---
'@kubb/studio': patch
---

An agent no longer sends Kubb Studio the fragment of a URL input or query parameters that look like credentials, such as `token` or `X-Amz-Signature`.
