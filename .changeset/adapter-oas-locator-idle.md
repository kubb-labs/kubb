---
'@kubb/adapter-oas': patch
---

Drop the cached source index that code frames use once it goes unused for a minute. A long-lived host, such as `kubb studio` or `kubb mcp`, no longer keeps a large spec in memory after its build.
