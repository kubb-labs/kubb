---
'@kubb/adapter-oas': patch
---

Code frames for every config of a run reuse the parsed spec. A long-lived host, such as `kubb studio` or `kubb mcp`, frees the cached specs once none of them has been used for a minute. Using any cached spec keeps all of them.
