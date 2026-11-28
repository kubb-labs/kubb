---
'@kubb/studio': patch
'@kubb/cli': patch
---

Enabling or removing a disabled plugin whose `// kubb:disabled` block was edited by hand is refused, and the config file stays as it is.
