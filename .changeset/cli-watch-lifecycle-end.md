---
'@kubb/cli': patch
---

`kubb generate --watch --reporter json` prints one JSON document when watching ends. `SIGINT` and `SIGTERM` exit with code 130 or 143 instead of 0.
