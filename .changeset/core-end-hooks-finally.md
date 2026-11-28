---
'@kubb/core': patch
---

Fire `kubb:setup:end` when setup fails and `kubb:hooks:end` when a run is aborted between `postGenerate` commands, so a listener that opens a phase or spinner on the start hook can always close it.
