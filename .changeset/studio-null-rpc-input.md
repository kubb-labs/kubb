---
'@kubb/studio': patch
---

Refuse a `null` input on `readInput`, `readFiles`, and `saveConfig` with the usual agent message, as the other agent commands do. Before, it threw a `TypeError`.
