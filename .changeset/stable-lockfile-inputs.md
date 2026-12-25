---
'@kubb/core': patch
---

`kubb-lock.json` no longer changes when an unrelated dependency is updated. Its `inputs` hash covered the installed version of every dependency, so a project with Renovate or Dependabot got a new lockfile diff and merge conflicts on each dependency pull request. The hash now covers only what can change the generated files: Kubb, each dependency that depends on Kubb or ships a `kubb-extension.json`, and the formatter or linter that `output.format` and `output.lint` name. The first run after this update writes a new hash once.
