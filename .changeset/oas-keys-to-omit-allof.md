---
'@kubb/adapter-oas': minor
---

Fill `keysToOmit` from `allOf` members and property `$ref`s too. A request body built as `allOf: [$ref Base, {...}]`, or a property that points at a `readOnly` schema, now leaves its `readOnly` keys out of the request type. Responses do the same for `writeOnly` keys.
