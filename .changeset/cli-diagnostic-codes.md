---
'@kubb/cli': patch
---

Report known CLI failures with their own diagnostic code instead of `KUBB_UNKNOWN`. A missing config is `KUBB_CONFIG_NOT_FOUND`, a config that throws is `KUBB_CONFIG_FAILED`, a bad flag or environment variable is `KUBB_INVALID_ARGUMENT`, an insecure `KUBB_REGISTRY` is `KUBB_INSECURE_URL`, an unpaired CI run is `KUBB_STUDIO_NOT_PAIRED`, and background worker problems are `KUBB_STUDIO_WORKER_FAILED`. `kubb validate` without an adapter reports `KUBB_ADAPTER_REQUIRED`.
