---
'@kubb/adapter-oas': patch
---

Report `KUBB_INVALID_DOCUMENT` with the cycle's location when an `input` object refers back to itself, such as a spec another tool dereferenced. It used to fail with `Maximum call stack size exceeded`.
