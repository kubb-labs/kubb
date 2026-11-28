---
'@kubb/cli': patch
'@kubb/studio': patch
---

Tell a config parser crash apart from a parser that cannot load on this platform when Kubb edits `kubb.config.ts`. `kubb remove` no longer uninstalls a package when it cannot read the edited config back to check whether another entry still imports it.
