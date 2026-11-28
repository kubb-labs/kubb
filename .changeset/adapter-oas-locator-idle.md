---
'@kubb/adapter-oas': patch
---

Code frames for every config of a run reuse the parsed spec. A long-lived host, such as `kubb studio` or `kubb mcp`, frees a large spec a minute after its last use.
