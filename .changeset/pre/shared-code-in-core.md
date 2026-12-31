---
'@kubb/core': patch
'@kubb/cli': patch
'@kubb/studio': patch
'@kubb/build': patch
unplugin-kubb: patch
kubb: patch
---

Ship the code that the CLI, Kubb Studio, and the bundler plugin share once, inside `@kubb/core`, where each package used to bundle its own copy. `@kubb/core` gets two internal entries for it, `@kubb/core/internal` and `@kubb/core/internal/terminal`. They are not a public API and can change in any release.
