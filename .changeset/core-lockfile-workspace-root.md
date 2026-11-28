---
'@kubb/core': patch
---

Stop the lockfile's dependency walk at the workspace root, the first folder with a `pnpm-workspace.yaml`, a `.git`, or a `package.json` that sets `workspaces`. A stray `package.json` above the project, such as one in your home folder, no longer changes the hash. The first run after the upgrade can record a new hash once. The walk now reads files without blocking, and repeat builds in one process reuse the installed versions until a `package.json` or an install changes.
