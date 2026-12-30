---
'@kubb/kit': patch
---

Pass every field of the document metadata to an `output.banner` or `output.footer` function.

- `meta.license`, `meta.contact`, `meta.tags` and the other `BannerMeta` fields were always `undefined` before.
