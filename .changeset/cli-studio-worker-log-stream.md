---
'@kubb/cli': patch
---

Write the `kubb studio` background worker log through one stream, so a busy log no longer blocks the Studio connection or a generation. A full log now moves to `worker.log.1` instead of being emptied, so the recent lines stay readable.
