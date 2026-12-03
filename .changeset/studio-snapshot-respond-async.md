---
'@kubb/studio': minor
'@kubb/cli': minor
---

`kubb studio snapshot` sends the repository and the pull request of a GitHub Actions run as `repository` and `pullRequestNumber` in the upload metadata. It also sends `Prefer: respond-async`. When Kubb Studio answers `202`, it polls the snapshot's package URL until the snapshot is stored, and fails when storing failed or after 5 minutes.
