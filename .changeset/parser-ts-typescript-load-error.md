---
'@kubb/parser-ts': patch
---

Report a TypeScript that is installed but fails to load with its real error, instead of saying TypeScript is not installed. Both cases now carry the `KUBB_MODULE_NOT_FOUND` code and keep the load error as the cause.
