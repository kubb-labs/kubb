---
'@kubb/studio': patch
---

Studio generation and save fixes:

- A staging directory that cannot be removed no longer blocks later generations or reconnects.
- A failed config write on save now restores the spec files it replaced.
