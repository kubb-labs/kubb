---
'@kubb/core': patch
---

Name Kubb Studio and the extension registry in the `why:` line of `KUBB_INPUT_REQUEST_FAILED`.

- A refused `kubb studio push` or `kubb studio build` blamed a URL set as `input` before.
- The line now also covers a request that times out.
