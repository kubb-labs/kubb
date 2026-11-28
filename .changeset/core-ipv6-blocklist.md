---
'@kubb/core': patch
---

Refuse more IPv6 ranges in the public-only checks for git inputs and `createPublicFetch`: the local-use NAT64 prefix `64:ff9b:1::/48`, the discard prefix `100::/64`, Teredo `2001::/32`, and 6to4 `2002::/16`. Each of these can reach a private IPv4 address.
