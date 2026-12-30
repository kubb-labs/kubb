---
'@kubb/cli': minor
'@kubb/studio': minor
'kubb': minor
---

The `kubb studio` commands moved from `@kubb/cli` to `@kubb/studio`, and so did the native `@napi-rs/keyring` dependency. The commands, their flags, and their output stay the same. Without `@kubb/studio`, `kubb studio` prints how to install it.
