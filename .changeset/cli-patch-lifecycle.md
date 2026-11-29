---
'@kubb/cli': patch
'@kubb/studio': patch
---

CLI exit and watch fixes:

- A failed `kubb generate`, `kubb validate`, or `kubb init` keeps its exit code.
- Ctrl+C in `kubb generate --watch` stops the watcher even while a spinner runs.
- `kubb generate --watch --reporter json` prints one JSON document when watching ends.
- In `kubb generate --watch`, `SIGINT` and `SIGTERM` exit with code 130 or 143 instead of 0.
- A config parser crash is no longer reported as an unsupported platform.
- `kubb remove` keeps a package installed when it cannot read the edited config back.
- `kubb studio stop` says when no background connection is running.
- `kubb studio status` stays accurate after one failed write of the worker state.
