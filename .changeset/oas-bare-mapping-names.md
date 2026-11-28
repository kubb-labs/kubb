---
'@kubb/adapter-oas': patch
---

Read a bare schema name in a discriminator `mapping` (`mapping: { dog: Dog }`) as `#/components/schemas/Dog`. Union members are now narrowed to their discriminator values, and the keys of nested discriminators are kept.
