---
'@kubb/adapter-oas': patch
---

Keep the source indexes that code frames use for the last few specs of a run, and drop them once they go unused for a minute. A run of several configs no longer parses a spec again to print a code frame, and a long-lived host, such as `kubb studio` or `kubb mcp`, no longer keeps a large spec in memory after its build.
