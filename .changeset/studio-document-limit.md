---
'@kubb/studio': patch
---

`readDocument` refuses a document over 24 MB with `The API document is too large to send`. Kubb Studio takes 32 MB per message, and a larger reply failed the runner's connection.
