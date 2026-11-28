---
'@kubb/cli': minor
---

Add `KUBB_STUDIO_CONTROL_PORT` to choose the loopback port of the `kubb studio start` background worker. Set it when another program already uses the port Kubb derives from the project folder. The error for an occupied port now names the port and this variable.
