---
'@kubb/studio': patch
---

Check the `agent` in a pairing approval before `pollForPairingToken` returns it. An approval without a valid agent now fails with the empty pairing response error instead of crashing later on `agent.slug`.
