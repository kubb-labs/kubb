---
'@kubb/cli': minor
---

`kubb studio snapshot` describes changes in the words `kubb generate` uses, such as `2 added · 1 modified · 1 deleted  vs main`, instead of `+2 files  ~1 changed  -1 removed  vs main`. With `--json`, a failed run now prints `{ "status": "failed", "diagnostics": [...] }` to stdout, each diagnostic with its code, location, fix, and docs link, so a pipeline can report why it failed.
