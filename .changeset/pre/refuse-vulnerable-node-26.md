---
'@kubb/cli': patch
'kubb': patch
---

The Kubb CLI refuses to run on Node.js 26.0.0 to 26.15.0. These versions have CVE-2026-143945, a `JSON.parse` flaw that can run remote code from a crafted spec.

- Update to Node.js 26.15.1 or later. Node.js 24 is not affected.
