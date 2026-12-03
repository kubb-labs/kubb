---
'@kubb/cli': patch
'@kubb/parser-ts': patch
'@kubb/studio': patch
'unplugin-kubb': patch
---

Update `yuku` to 0.29. Generated code and the JavaScript that `unplugin-kubb` loads stay the same.

- Compiles an `enum` declared inside a function to an object. `unplugin-kubb` dropped it before.
