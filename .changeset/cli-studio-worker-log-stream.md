---
'@kubb/cli': patch
---

Writing the `kubb studio` worker log no longer blocks the Studio connection or a generation. A full log moves to `worker.log.1`, so the recent lines stay readable.
