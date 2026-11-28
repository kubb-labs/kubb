---
'@kubb/studio': patch
---

Report a plugin whose peer dependency is missing as a load failure with the peer's error, not as the plugin itself missing. A missing adapter or parser package now reports `KUBB_MODULE_NOT_FOUND` instead of `KUBB_UNKNOWN`.
