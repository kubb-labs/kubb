---
'@kubb/core': patch
---

Split `output.postGenerate` commands like a shell does for quotes. `--flag="a b"` is now one argument, `--flag=a b`, instead of two, and a backslash escapes a quote or a space. Commands still run without a shell, which the configuration reference now says.
