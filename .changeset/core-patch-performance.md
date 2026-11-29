---
'@kubb/core': patch
'@kubb/cli': patch
---

Faster shared configs and steadier lockfile hashes:

- A `defineConfig([...])` array with `shared` parses each spec once.
- Shared schema detection is faster on long chains of refs.
- The `kubb-lock.json` hash ignores a `package.json` above the workspace root. A project with such a file gets a new hash on its next run.
- The update notice says to run `npm install -D kubb@latest`.
- The published package no longer lists files that do not exist.
- The README lists the `@kubb/core` exports and installs `kubb` for `defineConfig`.
