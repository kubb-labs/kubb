---
'@kubb/adapter-oas': patch
---

Read OpenAPI 3.0 and Swagger 2.0 specs faster. Kubb now converts a 3.0 spec to 3.1 in one pass, not three. A run on a spec of about 1 MB takes 65 to 75 ms less.

A binary schema property called `schema`, inside a property called `content`, now becomes a `Blob`. It lost its type before.
