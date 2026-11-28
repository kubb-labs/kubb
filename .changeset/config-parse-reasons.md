---
'@kubb/cli': patch
'@kubb/studio': patch
---

A config parser crash is no longer reported as a parser that cannot load on this platform. `kubb remove` keeps a package installed when it cannot read the edited config back.
