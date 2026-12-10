---
'@kubb/adapter-oas': patch
---

In `preserve` mode, a union member whose discriminator is optional now makes it required with the member's own enum, such as `Sedan & { type: SedanTypeEnum }` for `enums: 'root'`. Since 5.41.0, every member was typed with one shared `TypeEnum` that held only the first member's value, so `SUV` was typed `type: 'Sedan'`. With plugin-ts `enum: { type: 'enum' }` or `'constEnum'`, a literal on the copy was also `never`, because `Sedan.type` is a different enum. A member that already requires the discriminator, for example through a base schema it includes, is no longer intersected with a copy, so `Car` prints as `Sedan | SUV`.
