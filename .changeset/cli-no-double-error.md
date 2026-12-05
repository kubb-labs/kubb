---
'@kubb/cli': patch
---

Print a command error once. An unknown flag such as `kubb generate --nope` now prints the flag error and the `--help` hint, without the `AggregateError` stack trace after it.
