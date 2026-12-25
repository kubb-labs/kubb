---
'@kubb/core': patch
---

`kubb-lock.json` no longer holds `inputs`, the hash of the config, the spec, and the installed version of every dependency. The file changed with each dependency update, which gave a project with Renovate or Dependabot a new diff and merge conflicts on unrelated pull requests. The hash now lives under `node_modules/.cache/kubb/inputs`, so the lockfile changes only when a generated file changes. `--check` and `--dry-run` work as before.

A fresh checkout has no hash yet, so its first `kubb generate` builds and runs `output.format` and `output.lint` instead of skipping. A CI job that runs a plain `kubb generate` needs the formatter and linter installed.

`Lockfile#inputs()` and the options of `Lockfile#write()` are removed. `write()` now returns a `LockfileRecord` for the files it wrote, and `Lockfile#recordOf(files)` compares against it.
