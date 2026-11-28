---
'@kubb/cli': patch
---

Keep `kubb studio status` accurate after one failed write of the background worker's `worker.json`. Later state changes are saved again instead of failing forever.
