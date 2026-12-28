---
'@kubb/adapter-oas': patch
---

Keep `oneOf` and `anyOf` next to `allOf`. `{ allOf: [Pet], oneOf: [Cat, Dog] }` now gives `Pet & (Cat | Dog)`, where it gave `Pet`.
