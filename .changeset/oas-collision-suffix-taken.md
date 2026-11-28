---
'@kubb/adapter-oas': patch
---

A collision suffix that is already a component name counts up, so components `Pet` and `PetSchema` plus a response `Pet` give `PetSchema2` instead of losing a schema.
