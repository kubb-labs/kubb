---
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/studio': patch
---

Add the hooks `kubb:plugins:start` and `kubb:plugins:done`, and deprecate the hooks Kubb v6 removes.

- A `kubb/kit` plugin that sets `hooks` reports `KUBB_DEPRECATED`, because v6 refuses it.
- `stored`, `addHooks()`, `printSummary()` and every other hook API that v6 removes shows a hint in the editor.
- `kubb:file:processed` passes the printed text as `file.text`, and `formatFileRow` is exported from `@kubb/studio/protocol`.
- `studio:disconnected` passes `retryDelayMs`, which replaces `studio:reconnecting`.
