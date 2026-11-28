---
'@kubb/studio': minor
'@kubb/core': minor
---

Make `InvalidAgentTokenError` and `IncompatibleAgentError` extend `Diagnostics.Error`, like the pairing errors. A rejected token reports `KUBB_STUDIO_REFUSED`, and an agent too old for Studio reports the new `KUBB_STUDIO_INCOMPATIBLE`, each with a fix. `PairingCanceledError` stays a plain `Error`, since a cancel is not a problem to report.
