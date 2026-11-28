---
'@kubb/adapter-oas': patch
---

Run `kubb validate` and the build-time check through the same validator call, so both report the same problems. `kubb validate` now prints them without color codes, and a validator failure such as an unreadable `$ref` is reported as `KUBB_INVALID_SPEC`.
