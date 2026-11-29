---
'@kubb/adapter-oas': patch
---

Adapter-oas parsing fixes:

- Keep a property named `__proto__` when merging `allOf` members.
- A bare schema name in a discriminator `mapping` now narrows union members like a `$ref`.
- A collision suffix that is already taken counts up, such as `PetSchema2`, instead of losing a schema.
- YAML syntax errors show their reason, line and column.
- A multi-document YAML spec fails with `KUBB_INVALID_DOCUMENT`.
- A self-referencing `input` object fails with `KUBB_INVALID_DOCUMENT` and the cycle's location.
- Find an `$id` or `$anchor` inside an `x-` named header, parameter or response.
- A property named like a keyword keeps its `default`, `example` and `x-` keys.
- `kubb validate` reports the same problems as the build, without color codes.
- `kubb validate` reports a validator failure as `KUBB_INVALID_SPEC`.
- `discriminator: 'propagate'` also pins the property on a child renamed by a collision.
- A `$ref` to a boolean `false` schema generates `never`.
- A missing `$ref` file under a refused path is reported as not found.
