---
'@kubb/adapter-oas': patch
---

In OpenAPI 3.1, a base schema with a `discriminator` mapping now types its discriminator property as the mapped values plus its own schema name, such as `'circle' | 'Base'`. The base stays valid on its own. Children that extend it through `allOf` stay narrowed to their own values. Output for Swagger 2.0 and OpenAPI 3.0 documents does not change.
