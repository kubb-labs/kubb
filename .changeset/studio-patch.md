---
'@kubb/studio': patch
---

Studio input checks:

- Clamp `heartbeatInterval` to at least 1000 ms.
- Refuse malformed pairing approvals, snapshot responses, and agent commands with a clear error.
