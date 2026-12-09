---
'@kubb/cli': minor
'@kubb/build': minor
---

`kubb studio build` works outside CI, and every build belongs to a Studio project.

- `kubb studio build` also runs outside CI. It still needs `KUBB_TOKEN`, a CI token for the project.
- Studio names the package after the project. `--name` is removed, and the `name` in `package.json` is no longer read.
- New `--bump patch|minor|major`. The version comes from `--package-version`, then `--bump`, then `version` in `package.json` in a project with semver versions, then a patch bump, or the next date version in a project with date versions. Studio refuses a version that is not valid semver, already exists, or is not higher than the last release, and `--bump` in a project with date versions. The CLI then exits with Studio's message.
- A CI token must name a project. Create one under Settings, Integrations, CI, and replace `KUBB_TOKEN`.
- `@kubb/build` drops `packageName`, makes `version` optional, and adds `bump` and `packageJsonVersion`. `pack()` returns a tarball named `kubb-build@0.0.0`, which Studio renames on upload.
- When a CI runner belongs to another project, the CLI shows Studio's message, which asks for a token of that project or another `--id`.

```diff
- kubb studio build --name @acme/api --package-version 1.2.0
+ kubb studio build --package-version 1.2.0
```
