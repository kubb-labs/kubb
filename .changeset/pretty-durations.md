---
'@kubb/core': patch
'@kubb/cli': patch
---

Durations in the CLI output, the reporters, and the HTML report now read in the largest fitting unit with `pretty-ms`, such as `1.5s`, `36s`, or `2m 34s`. Before, a duration read as `1.50s` or `2m 34.6s`, and the HTML report showed milliseconds only, such as `154,636ms`.
