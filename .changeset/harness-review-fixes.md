---
'@kubb/core': patch
'@kubb/cli': patch
---

Close gaps in the `security` rules: `net: false` stays closed, IPv6 patterns match, and `kubb validate` applies the rules.

- Keep an earlier `true` when a set only adds `deny`, `proxy`, or `transport`.
- Give a host on `NO_PROXY` a direct connection with the address check.
- Trust only the URL input itself on a restricted run, not its whole host.
