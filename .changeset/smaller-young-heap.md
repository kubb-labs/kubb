---
'@kubb/cli': patch
---

`kubb generate` needs about 27% less memory at its peak on a spec of 1 MB. Node.js now cleans up unused memory sooner while it generates. To turn this off, set the size yourself with `NODE_OPTIONS=--max-semi-space-size=16`.
