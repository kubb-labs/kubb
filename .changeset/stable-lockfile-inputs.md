---
'@kubb/core': patch
---

`kubb-lock.json` no longer holds `inputs`, the hash of the config, the spec, and the installed version of every dependency. The file changed with each dependency update, which gave a project with Renovate or Dependabot a new diff and merge conflicts on unrelated pull requests. The hash now lives in `node_modules/.cache/kubb/inputs.json`, so the lockfile changes only when a generated file changes. `--check` and `--dry-run` work as before. A fresh checkout has no hash yet, so its first `kubb generate` builds instead of skipping.
