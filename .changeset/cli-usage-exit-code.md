---
'@kubb/cli': patch
---

Exit with code 2 for a wrong flag, argument, or environment variable, so `kubb generate --check` keeps 1 for out-of-date files.

- Covers unknown flags, bad values, a missing or malformed extension id, and `KUBB_INVALID_ARGUMENT` errors in every command.

```diff
  kubb generate --check --reporter jsn
- exit 1   # read by CI as "out of date"
+ exit 2
```
