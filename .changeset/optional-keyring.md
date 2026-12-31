---
'@kubb/studio': patch
kubb: patch
---

`@napi-rs/keyring` is now an optional peer dependency of `@kubb/studio`, which takes about 2.9 MB off every `kubb` install. To keep the Studio token in the system keychain, install `@napi-rs/keyring` next to `kubb` and pair again. Without it, the token stays in the credential file in `KUBB_HOME`, and `kubb studio` prints a tip after pairing.
