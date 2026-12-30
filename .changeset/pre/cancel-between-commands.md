---
'@kubb/core': patch
---

Start no further command after a run is canceled between two `output.postGenerate` commands.

- On Node.js 24.0 to 24.11 and 25, the next command still started, and was then stopped.
