---
'@kubb/cli': patch
'@kubb/studio': patch
---

Send no string value of a plugin option in telemetry. Each one is now `"string"`.

- One-word values, such as `output.path: 'types'`, were sent as written, so a name you chose could leave your machine.
