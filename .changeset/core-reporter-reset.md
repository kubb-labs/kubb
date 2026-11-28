---
'@kubb/core': minor
'@kubb/cli': patch
---

Reporters from `createReporter` get `reset`, which `kubb generate` calls at the start of each run, so an aborted run's reports never reach the next JSON document.
