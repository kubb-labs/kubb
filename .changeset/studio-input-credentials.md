---
'@kubb/studio': patch
---

Leave more credentials out of the input URL an agent reports to Kubb Studio. Query parameters whose name looks like a credential, such as `token`, `api_key`, `signature`, or `X-Amz-*`, are removed, and so is the fragment of a URL input. A git input keeps its fragment, which holds the ref and the spec path.
