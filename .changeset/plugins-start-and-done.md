---
'@kubb/core': patch
'@kubb/kit': patch
'@kubb/studio': patch
---

Add the hooks `kubb:plugins:start` and `kubb:plugins:done`, and deprecate the hooks Kubb v6 removes.

- A `kubb/kit` plugin that sets `hooks` reports `KUBB_DEPRECATED`, because v6 refuses it.
- `debug` of `connectRunner()` and the event fields v6 removes are deprecated.
