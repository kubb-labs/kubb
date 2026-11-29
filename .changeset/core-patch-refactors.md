---
'@kubb/core': patch
---

Legacy hook event fixes:

- A failing `kubb:command:line` listener no longer blocks `kubb:hook:line` listeners.
- A failing `kubb:commands:end` listener no longer stops `kubb:hooks:end` from firing.
