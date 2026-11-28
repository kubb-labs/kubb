---
'@kubb/core': patch
---

The public-only checks now refuse the NAT64 local-use, discard, Teredo, and 6to4 IPv6 ranges, which can reach a private IPv4 address.
