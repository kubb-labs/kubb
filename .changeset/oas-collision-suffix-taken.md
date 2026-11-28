---
'@kubb/adapter-oas': patch
---

Keep every schema when a collision suffix is already a component name. With components `Pet` and `PetSchema` and a response `Pet`, the `Pet` schema is now named `PetSchema2` instead of overwriting `PetSchema`. A numeric suffix counts up the same way.
