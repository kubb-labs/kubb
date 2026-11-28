---
'@kubb/cli': patch
---

End `kubb generate --watch` cleanly. Reporters now write once, when watching ends, so `--watch --reporter json` prints a single JSON document that covers every build. `SIGINT` and `SIGTERM` stop the watcher, write the reports, and exit with code 130 or 143 instead of 0.
