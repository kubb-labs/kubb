---
'@kubb/cli': patch
---

End failed `kubb generate`, `kubb validate`, and `kubb init` runs by setting the exit code instead of calling `process.exit()`. The exit codes stay the same, and the anonymous telemetry report of a failed run is no longer dropped.
