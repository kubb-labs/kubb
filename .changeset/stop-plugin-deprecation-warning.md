---
'@kubb/kit': patch
---

Stop the `KUBB_DEPRECATED` warning for a plugin that uses an API Kubb v6 removes.

- If it stays, a plugin still uses an older `@kubb/kit`. Update `kubb` and `@kubb/*` together, such as with `pnpm update kubb "@kubb/*"`.
