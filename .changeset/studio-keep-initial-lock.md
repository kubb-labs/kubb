---
'@kubb/studio': patch
---

Reuse a kept initial output and record it in one step, so a generation recorded at the same moment can no longer evict it in between and leave the index pointing at deleted files.
