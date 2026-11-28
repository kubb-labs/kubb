---
'@kubb/cli': patch
---

Offer `--token` on `kubb studio snapshot` only, and deprecate it in favor of `KUBB_TOKEN`. `kubb studio connect`, `start`, and `login` listed the flag but never read it. A flag shows the CI API key in the process list and the shell history, so `snapshot` now warns when it gets one.
