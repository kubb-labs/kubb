---
'@kubb/cli': patch
---

Send one telemetry event per `kubb generate` run instead of one per config. The event lists the plugins, files, and diagnostics of every config, and fails when any config failed. `--watch` sends one for its first build only, so a long session no longer starts a process per rebuild.
