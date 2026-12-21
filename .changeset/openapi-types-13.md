---
'@kubb/adapter-oas': patch
---

Update the bundled `openapi-types` to 13, so the exported OpenAPI types accept boolean schemas. A numeric server variable value, such as `default: 8443`, now reaches plugins as a string.
