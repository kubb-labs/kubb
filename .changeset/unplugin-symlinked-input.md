---
'unplugin-kubb': patch
---

An import of a config's `input` file now loads as a spec module when the project path goes through a symlink, such as macOS's `/var` to `/private/var`. Vite, Rolldown, esbuild, and Rspack hand the plugin the real path, so the file used to load as plain JSON.
