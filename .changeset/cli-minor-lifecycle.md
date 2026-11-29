---
'@kubb/cli': minor
---

Studio worker and project changes:

- Set `KUBB_STUDIO_CONTROL_PORT` to choose the `kubb studio start` worker port.
- `kubb studio` identifies a project by its config folder, so subfolders reuse its pairing. A project paired from a subfolder with an older CLI pairs again once.
