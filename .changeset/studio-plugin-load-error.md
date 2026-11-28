---
'@kubb/studio': patch
---

An installed extension that fails to load, for example on a missing peer, is reported with its own error under `KUBB_PLUGIN_FAILED`, `KUBB_ADAPTER_FAILED`, or `KUBB_PARSER_FAILED`. A missing plugin reports `KUBB_PLUGIN_NOT_FOUND`, and a missing adapter or parser reports `KUBB_MODULE_NOT_FOUND`.
