---
'@kubb/adapter-oas': patch
---

Find an `$id` or `$anchor` inside a header, parameter or response whose name starts with `x-`, such as a header named `x-rate-limit`. A property named like a keyword, such as `properties` or `headers`, no longer has its `default` or `example` data read as schemas.
