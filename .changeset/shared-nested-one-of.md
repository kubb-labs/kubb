---
'@kubb/adapter-oas': patch
---

Read the discriminator values of a member when two of its `oneOf` alternatives lead to the same nested schema. Such a member now gives `Nested`, where it gave `Nested & { petType: 'cat' | 'dog' }`. Kubb also finds duplicate discriminator values in it.
