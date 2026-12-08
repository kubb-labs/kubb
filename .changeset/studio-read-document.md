---
'@kubb/core': patch
'@kubb/studio': patch
---

Add `readDocument` to the Kubb Studio runner. It returns the OpenAPI document a kept run generated from, whatever the input was: a file, a URL, a git file, or content Studio sent. Kubb Studio renders it as API docs. A runner keeps the document only with `--allow-read-input`, and refuses the call without it. `BuildOutput` and the result of `generate` gain `document`, the source document the adapter parsed. A document over 24 MB is refused with `The API document is too large to send`, so the reply always fits in one message to Studio.
