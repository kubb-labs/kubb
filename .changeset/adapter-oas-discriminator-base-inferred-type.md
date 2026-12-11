---
'@kubb/adapter-oas': patch
'@kubb/core': patch
---

In OpenAPI 3.1, a base schema with a `discriminator` mapping now types its discriminator property as the mapped values plus its own schema name, such as `'circle' | 'Base'`, so the base stays valid on its own. Children that extend it through `allOf` stay narrowed to their own values.

A schema without `type` that has `minLength`, `maxLength`, `pattern`, `minimum`, `maximum`, `contentMediaType`, or `contentSchema` still gets an inferred type. Kubb now does this in one place and reports the new `KUBB_INFERRED_TYPE` warning with the schema name.
