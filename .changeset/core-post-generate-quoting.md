---
'@kubb/core': patch
---

`output.postGenerate` keeps `--flag="a b"` as one argument. Commands still run without a shell, so put `&&` or pipes in a package script.
