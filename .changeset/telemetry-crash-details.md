---
'@kubb/cli': patch
---

Send anonymous crash details with telemetry: where a diagnostic points and the wrapped error's class, code, and Kubb stack frames. The error codes are also span attributes, `kubb.errors` and `kubb.error.<code>`. A failed `kubb validate`, `kubb studio`, or config load sends its diagnostic.
