---
'@kubb/cli': patch
'@kubb/adapter-oas': patch
---

Send anonymous crash details with telemetry: where a diagnostic points and the wrapped error's class, code, and Kubb stack frames. The error codes are also span attributes, `kubb.errors` and `kubb.error.<code>`. A failed `kubb validate`, `kubb studio`, or config load sends its diagnostic. `KUBB_INPUT_NOT_FOUND` keeps the file system error as its cause, so the output and telemetry tell a missing file (`ENOENT`) from one without access (`EACCES`).
