---
'@kubb/adapter-oas': patch
---

Clean up how `@kubb/adapter-oas` reads older specs. The loader now removes a boolean `exclusiveMinimum` or `exclusiveMaximum` from a loaded document, so the schema converters read only the numeric OpenAPI 3.1 form. Generated output does not change.
