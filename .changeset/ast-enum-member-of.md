---
'@kubb/ast': patch
'@kubb/kit': patch
'@kubb/adapter-oas': patch
---

An enum node can name the referenced enum its values belong to, through `memberOf`.

- In `preserve` mode, `@kubb/adapter-oas` sets it on a discriminant when the member types the discriminator property with an enum `$ref` that holds every mapped value, such as a shared `PetType`.
- `macroDiscriminatorEnum` takes a `memberOf` option and passes it to the enum it builds.
- The import graph does not walk `memberOf`, so a plugin that prints the literal imports nothing new. A plugin that prints the enum member, such as plugin-ts with `enum: { type: 'enum' }`, imports the enum itself.
