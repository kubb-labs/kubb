---
'@kubb/studio': patch
kubb: patch
---

Keep the Kubb Studio token in the system keychain, next to the runner key: macOS Keychain, Windows Credential Manager, or Secret Service on Linux. Without a keychain, such as in Docker or over SSH, the token stays in `credentials.json`, which only its owner can now read on macOS and Linux. A token from an older version moves to the keychain the next time it is renewed.
