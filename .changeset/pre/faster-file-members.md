---
'@kubb/ast': patch
---

`createFile` merges the imports, exports and sources of a file about 20% faster. Each import name is looked up in the source once, a file with one import skips the sort, and the file text is collected in one pass. The files it returns are the same.
