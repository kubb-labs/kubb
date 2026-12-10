---
'@kubb/adapter-oas': patch
---

With `discriminator: 'propagate'`, a discriminator child that is only a single-member `allOf`, such as `allOf: [{ $ref: Target }]`, now gets its discriminant. `@kubb/plugin-ts` prints it as `Target & { type: 'two' }` instead of a plain `Target` alias. The shared `Target` schema stays as it is.
