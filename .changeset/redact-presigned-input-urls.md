---
'@kubb/adapter-oas': patch
---

Errors about a URL `input` no longer include its query string or fragment, so the signature of a presigned URL, such as the one Kubb Studio gives a runner, stays out of logs. Kubb still fetches the full URL.
