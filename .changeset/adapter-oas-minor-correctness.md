---
'@kubb/adapter-oas': minor
---

Adapter-oas schema and validation additions:

- Leave inherited and referenced `readOnly` keys out of requests and `writeOnly` keys out of responses.
- Validate OpenAPI 3.2 documents, so `kubb validate` reports their problems.
