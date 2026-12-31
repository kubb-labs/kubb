---
'kubb': patch
'@kubb/cli': patch
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/adapter-oas': patch
'@kubb/studio': major
'@kubb/build': patch
---

Installing `kubb` now takes about 12 MB on disk in place of 27 MB.

- The packages ship minified JavaScript with source maps, which leave out the source of bundled libraries. Function and class names are kept, so a stack trace still names its frames. Run Node with `--enable-source-maps` to get source lines.
- Pure JavaScript dependencies, such as `js-yaml`, `gunshi`, `@clack/prompts`, and `@readme/openapi-parser`, are bundled into each package and no longer installed next to it.
- `kubb generate --watch` uses Node's `fs.watch` in place of `chokidar`.
- `@kubb/studio` no longer uses the system keychain, and `@napi-rs/keyring` is removed. `kubb studio` keeps the runner key in the credential file next to the token. A project whose key is in the keychain pairs again: run `kubb studio pair`.
- `@kubb/studio` and `@kubb/build` call `fetch` directly, and `ofetch` is removed.
- `pretty-ms` is removed. Durations print as before.
