---
'@kubb/cli': minor
---

Identify a `kubb studio` project by the folder of its Kubb config instead of the current folder. Running `kubb studio` from a subfolder now reuses the project's pairing, agent, background worker, and saved permissions instead of pairing a new agent. A pairing an older CLI made from a subfolder, with its keychain item, moves to the project on the next run from that subfolder.
