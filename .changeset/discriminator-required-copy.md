---
'@kubb/adapter-oas': patch
---

In `preserve` mode with `enums: 'root'`, a union member whose discriminator is optional keeps its own literal again, such as `Sedan & { type: 'Sedan' }`. Since 5.41.0, every member was typed with one shared `TypeEnum` that held only the first member's value, and the generated file imported a `TypeEnum` that was never written.
