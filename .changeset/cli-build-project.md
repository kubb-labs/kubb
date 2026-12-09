---
'@kubb/cli': minor
'@kubb/build': minor
---

`kubb studio build` works outside CI, and every build belongs to a Studio project.

- `kubb studio build` also runs outside CI. It still needs `KUBB_TOKEN`, a CI token for the project.
- Studio names the package after the project. `--name` is removed, and the `name` in `package.json` is no longer read.
- New `--bump patch|minor|major`. The version comes from `--package-version`, then `--bump`, then `version` in `package.json`, then a patch bump. Studio checks it like the Build modal, and the CLI exits with Studio's message when it refuses one, such as a version that already exists or `--bump` in a project with date versions.
- A CI token must name a project. Create one under Settings, Integrations, CI, and replace `KUBB_TOKEN`.
- `@kubb/build` takes `apiKey` only. When a CI runner belongs to another project, the CLI shows Studio's message and asks for a token of that project or another `--id`.

```diff
- kubb studio build --name @acme/api --package-version 1.2.0
+ kubb studio build --package-version 1.2.0
```
