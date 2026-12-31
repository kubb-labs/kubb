---
'kubb': major
'@kubb/cli': major
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/adapter-oas': patch
'@kubb/studio': major
'@kubb/build': patch
---

Installing `kubb` now takes about 11 MB on disk in place of 27 MB.

- `kubb` no longer installs `@kubb/studio`. To use `kubb studio`, add it at the same version as `kubb`, such as `npm i -D @kubb/studio@beta` during the beta. Without it, `kubb studio` prints how to install it.
- The packages ship minified JavaScript with source maps, which leave out the source of bundled libraries. Function and class names are kept, so a stack trace still names its frames. Run Node with `--enable-source-maps` to get source lines.
- Pure JavaScript dependencies, such as `js-yaml`, `gunshi`, `@clack/prompts`, and `@readme/openapi-parser`, are bundled into each package and no longer installed next to it.
- `kubb generate --watch` uses Node's `fs.watch` in place of `chokidar`.
- `@kubb/studio` no longer installs `@napi-rs/keyring`. It is an optional peer: without it, `kubb studio` keeps the runner key in the credential file next to the token, and a key already in the keychain is not read. To keep using the keychain, add it: `npm i -D @napi-rs/keyring`.
- `@kubb/studio` and `@kubb/build` call `fetch` directly, and `ofetch` is removed.
- `pretty-ms` is removed. Durations print as before.
