---
'@kubb/adapter-oas': patch
---

In `preserve` mode, a union member whose schema already pins the discriminator to its mapped values is no longer intersected with the same literal.

- With plugin-ts printing enums as TypeScript `enum`, that intersection was `never`.
- Plugins print such a member as its own schema, such as `z.discriminatedUnion('petType', [catSchema, dogSchema])`.
- A member whose enum also allows values outside its mapping, such as a shared `PetType`, is still intersected. Its discriminant now links that enum through `memberOf`, so plugin-ts can print `PetType.cat`.

```diff
- export type Pet = Cat & { petType: 'cat' } | Dog & { petType: 'dog' }
+ export type Pet = Cat | Dog
```
