---
'@kubb/adapter-oas': patch
---

With `discriminator: 'propagate'`, propagate a discriminator declared on a property or on array `items` of a component schema. Each `$ref` member, such as `TargetOne`, now gets the required discriminant property, such as `type: 'one'`, the same as for a discriminator at the root of a schema.
