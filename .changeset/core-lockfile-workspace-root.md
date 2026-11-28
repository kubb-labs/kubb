---
'@kubb/core': patch
---

The `kubb-lock.json` hash ignores a `package.json` above the workspace root, the first folder with a `pnpm-workspace.yaml`, a `.git`, or a `package.json` that sets `workspaces`. If you have such a file, the first run after the upgrade records a new hash once.
