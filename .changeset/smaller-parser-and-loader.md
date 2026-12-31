---
'@kubb/core': minor
kubb: minor
'@kubb/cli': patch
'@kubb/studio': patch
unplugin-kubb: patch
---

Cut the install size of `kubb` from about 10 MB to about 4.7 MB.

- **Config loading.** Node.js now loads `kubb.config.ts` itself, and `jiti` is no longer installed. ES modules and CommonJS both work, with or without `"type": "module"`: `import` and `export`, `require` and `module.exports`, imports without an extension, enums, and JSX in an imported `.tsx` file. A config can no longer use a `namespace` that holds code, a constructor parameter property, or an alias from the `paths` of `tsconfig.json`.
- **Parser.** `@kubb/core` bundles the `yuku` parser once, without its WebAssembly build, and exports it as `@kubb/core/parser`. The native binary is an optional dependency of `@kubb/core`. On a platform without one, which is anything but macOS, Linux, or Windows on x64 or arm64, install `@yuku-toolchain/wasm`.
- **Bundler plugin.** `unplugin-kubb` bundles `unplugin`, so it installs 9 packages in place of 17.
- **Source maps.** The source maps no longer map the code of bundled libraries. A stack trace still resolves Kubb's own code to its file and line. A frame inside a bundled library keeps its function name and shows its position in the built file.
