---
'kubb': major
'@kubb/cli': major
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/adapter-oas': patch
'@kubb/studio': patch
---

Installing `kubb` now takes about 13 MB on disk in place of 27 MB.

- `kubb` no longer installs `@kubb/studio`. To use `kubb studio`, add it: `npm i -D @kubb/studio`. Without it, `kubb studio` prints how to install it.
- The packages ship minified JavaScript with source maps. Function and class names are kept, so a stack trace still names its frames. Run Node with `--enable-source-maps` to get source lines.
- Pure JavaScript dependencies, such as `js-yaml`, `gunshi`, `@clack/prompts`, and `@readme/openapi-parser`, are bundled into each package and no longer installed next to it.
- `kubb generate --watch` uses Node's `fs.watch` in place of `chokidar`.
- `pretty-ms` is removed. Durations print as before.
