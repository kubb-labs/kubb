---
'@kubb/kit': patch
---

`resolver.default.options` with a `variant` checks the declared names only when the plugin's templates are registered. Outside a build, such as in a test that renders one template, every name passes as before.
