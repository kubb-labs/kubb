---
'@kubb/studio': patch
---

Report the real error when an installed plugin, adapter, or parser fails to load, such as on a syntax error or a missing peer, with `KUBB_PLUGIN_FAILED` and its cause. Before, the agent retried from the project and reported a misleading "Make sure it is installed".
