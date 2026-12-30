---
'@kubb/core': patch
---

Report `KUBB_GIT_INPUT_FAILED` when Kubb cannot create the temporary folder for a git `input`.

- Under `--permission`, the message names the folder and the missing `--allow-fs-write` flag. It was a `KUBB_UNKNOWN` before.
