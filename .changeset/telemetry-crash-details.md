---
'@kubb/cli': patch
---

Send anonymous crash details with telemetry. Each `kubb.diagnostic` span event adds the location kind, the pointer's shape, the wrapped error's class and code, and the Kubb and Node.js stack frames. `kubb.errors` lists the error codes. A failed `kubb validate`, a failed `kubb studio`, and a config that fails to load send their diagnostic. Messages, names, and paths stay on your machine.
