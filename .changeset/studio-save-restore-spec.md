---
'@kubb/studio': patch
---

When a save from Studio fails to write the config, the spec files it replaced are put back, so the result matches what is on disk.
