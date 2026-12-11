---
'@kubb/adapter-oas': patch
'@kubb/core': patch
---

Kubb now reports the `KUBB_INFERRED_TYPE` warning, with the schema name, when a schema has no `type` and Kubb infers a string or number from keywords such as `minLength`, `pattern`, `minimum`, or `contentMediaType`. Add `type` to the schema to silence it.
