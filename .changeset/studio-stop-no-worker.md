---
'@kubb/cli': patch
---

Print `No background connection is running.` from `kubb studio stop` when there was no worker to stop, instead of claiming it stopped one.
