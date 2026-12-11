---
'@kubb/adapter-oas': patch
---

Clean up how `@kubb/adapter-oas` reads older specs. The loader now removes a boolean `exclusiveMinimum` or `exclusiveMaximum` from a loaded document, and adds `null` to the `enum` of a nullable schema from a Swagger 2.0 or OpenAPI 3.0 document. The schema converters no longer check the document version for enums. Generated output does not change, except for an empty `enum` on a nullable schema in such a document, which now holds `null`.
