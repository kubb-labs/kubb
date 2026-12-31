---
'@kubb/studio': minor
---

A runner key now holds an ML-DSA-65 key next to its Ed25519 key. A runner that pairs sends both public keys, and signs the connect challenge and each token refresh with both, so a signature stays safe if Ed25519 is broken by a quantum computer. `getRunnerPostQuantumPublicKey`, `signRunnerPayloadPostQuantum`, and `verifyRunnerPostQuantumSignature` are new exports. A runner paired before this keeps its Ed25519 key until it pairs again, and a Studio that does not know the new fields ignores them.
