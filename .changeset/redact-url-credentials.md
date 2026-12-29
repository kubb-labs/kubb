---
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/cli': patch
---

Keep the user name and password of a URL out of error output. A spec or registry URL with credentials, such as `https://user:password@example.com/openapi.yaml`, was printed in full when Node.js refused it.
