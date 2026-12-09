---
'@kubb/sandbox': patch
---

Fix a second `kubb add` in the browser sandbox, which failed with `npm error code E503`. npm asks again for a package in its cache with `If-None-Match`, and the npm registry refuses the CORS preflight a browser sends for that header. The runner in the sandbox build now serves the npm registry on guest port 7002 and hands each request on without its headers, as it does for the Kubb registry.
