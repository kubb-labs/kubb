---
'@kubb/adapter-oas': patch
---

A bare schema name in a discriminator `mapping`, such as `mapping: { dog: Dog }`, now narrows union members like a full `$ref`.
