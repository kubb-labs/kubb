---
'@kubb/adapter-oas': patch
---

An `input` object that refers back to itself fails with `KUBB_INVALID_DOCUMENT` and the cycle's location. Pass the spec before another tool dereferences it.
