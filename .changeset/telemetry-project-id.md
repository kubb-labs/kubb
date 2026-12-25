---
'@kubb/cli': patch
---

Telemetry sends `kubb.project_id`, a hash of the git `origin` remote, to count how many projects hit a problem. The remote itself is never sent.
