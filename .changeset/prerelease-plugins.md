---
'@kubb/cli': patch
---

`kubb init`, `kubb add`, and `kubb update` install plugins that work on a Kubb beta. On Kubb `6.0.0-beta.1`, they take each `@kubb/*` extension from the npm tag `beta` instead of the stable version in the registry, which supports only Kubb 5.
