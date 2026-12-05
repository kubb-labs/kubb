---
'@kubb/cli': patch
---

Exit `kubb studio` with 130 on Ctrl+C and 143 on `SIGTERM`, as `kubb generate --watch` does. Pressing `b` still exits with 0.
