---
'@kubb/cli': patch
---

Start every `kubb` command after the first one faster. Node.js now keeps the compiled code in the temp folder of your system, so it does not compile Kubb again on each run. Set `NODE_DISABLE_COMPILE_CACHE=1` to turn this off.
