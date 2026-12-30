---
'@kubb/cli': patch
'@kubb/studio': patch
---

Exit with `130` on Ctrl+C while a spinner shows.

- A script no longer reads a canceled run as a finished one. Kubb exited with `0` before.
