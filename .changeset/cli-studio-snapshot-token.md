---
'@kubb/cli': minor
---

Remove the deprecated `--token` flag from `kubb studio snapshot`, which now reads the CI API key from `KUBB_TOKEN` only.

```diff
- kubb studio snapshot --token $KEY
+ KUBB_TOKEN=$KEY kubb studio snapshot
```
