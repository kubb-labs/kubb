---
'@kubb/cli': patch
---

Send one telemetry event per `kubb generate` run instead of one per config. The event lists the plugins, files, and diagnostics of every config. Its status is `failed` when any config failed. `--watch` sends one event, for its first build.
