---
'@kubb/cli': patch
---

Send anonymous crash details with telemetry so a failed run can be traced to its cause. Each `kubb.diagnostic` span event now also holds the location kind, the pointer's shape with names replaced by `*`, the wrapped error's class and code, and the Kubb and Node.js frames of its stack. The span lists the error codes as `kubb.errors` and `kubb.error.<code>`. A failed `kubb validate`, a failed `kubb studio`, and a config that fails to load now send their diagnostic too. Messages, names, and paths still stay on your machine.
