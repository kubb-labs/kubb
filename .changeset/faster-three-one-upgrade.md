---
'@kubb/adapter-oas': patch
---

Upgrade an OpenAPI 3.0 document to 3.1 about six times faster. The adapter now makes the changes of `@scalar/openapi-upgrader` in one pass of its own, and the upgraded document is the same, with one fix: a nullable schema whose `type` is already a list gets `null` added to that list, where the list was nested inside a new one before. On the 14.7 MB GitHub REST API spec the upgrade takes about 80 ms, down from about 500 ms.

A 3.0 spec passed to `input` as an object now keeps its `openapi` version. Before, the upgrade set it to `3.1.1` on that object.
