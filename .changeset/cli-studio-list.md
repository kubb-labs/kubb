---
'@kubb/cli': minor
'@kubb/core': patch
---

Replace `kubb studio status` with `kubb studio list`, which shows every project on this machine that is paired with Kubb Studio, in a table like `kubb list`.

```diff
- kubb studio status
+ kubb studio list
```

```text
PROJECT          RUNNER    ORG   STUDIO                   WORKER     PID    UPTIME
~/code/petstore  runner-1  acme  https://studio.kubb.dev  connected  48213  2h 14m
```

Run it from any folder. To change permissions, run `kubb studio permissions`. `kubb studio start` prints the worker log path.
