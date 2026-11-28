---
'@kubb/kit': patch
---

Run a plugin's macros before an operation-based `include` decides which schemas to keep. A macro that moves an operation into the include, for example by changing its tags, now keeps the schemas that operation uses, so its imports resolve. Each operation's macros run once per plugin.
