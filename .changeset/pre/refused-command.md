---
'@kubb/core': patch
---

Report `KUBB_POST_GENERATE_FAILED` when Node.js refuses to start an `output.postGenerate` command.

- Under `--permission`, the message names the missing `--allow-child-process` flag. It was a `KUBB_UNKNOWN` before.
- A refused formatter or linter reports `KUBB_FORMAT_FAILED` or `KUBB_LINT_FAILED`.
