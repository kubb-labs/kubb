---
'@kubb/cli': patch
---

Share one key listener between `kubb generate --watch` and `kubb studio`. Watch mode now lifts clack's Ctrl+C alias while it reads keys, like `kubb studio`, and stops listening cleanly instead of adding an exit handler on each run.
