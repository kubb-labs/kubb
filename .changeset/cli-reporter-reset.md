---
'@kubb/cli': patch
---

Reset each reporter's buffered reports when a run starts, so reports of an aborted run never appear in the next `--reporter json` document.
