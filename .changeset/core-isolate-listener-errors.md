---
'@kubb/core': minor
---

Isolate a plugin's hook listener errors to that plugin, as visit hook errors already are. When a listener on `kubb:build:start`, `kubb:plugin:end`, `kubb:plugins:end`, or another build hook throws, Kubb reports `KUBB_PLUGIN_FAILED` for its plugin and keeps going, so the other plugins' files are still written. Before, the error stopped the build before any file was written.
