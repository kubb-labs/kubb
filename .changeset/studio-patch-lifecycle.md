---
'@kubb/studio': patch
---

Studio reliability fixes:

- Generations saved at the same moment no longer lose index entries or exceed limits.
- An extension that fails to load reports its own error instead of a not-found code.
- Terminal escape codes are removed from every error, diagnostic, and hook line sent to Studio.
