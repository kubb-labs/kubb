---
'@kubb/core': minor
---

Add `reset` to reporters made with `createReporter`. It drops the reports a run buffered when it ended without `kubb:lifecycle:end`, such as an aborted run. `kubb generate` calls it on `kubb:lifecycle:start`, so a reporter reused in one process never mixes an earlier run's reports into the next JSON document.
