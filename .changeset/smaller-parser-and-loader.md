---
'@kubb/core': minor
kubb: minor
'@kubb/cli': patch
'@kubb/studio': patch
unplugin-kubb: patch
---

Cut the install size of `kubb` from about 10 MB to about 6.4 MB.

- **Parser.** `@kubb/core` bundles the `yuku` parser once, without its WebAssembly build, and exports it as `@kubb/core/parser`. The native binary is an optional dependency of `@kubb/core`. On a platform without one, which is anything but macOS, Linux, or Windows on x64 or arm64, install `@yuku-toolchain/wasm`.
- **Bundler plugin.** `unplugin-kubb` bundles `unplugin`, so it installs 10 packages in place of 17.
- **Source maps.** The source maps no longer map the code of bundled libraries. A stack trace still resolves Kubb's own code to its file and line. A frame inside a bundled library keeps its function name and shows its position in the built file.
