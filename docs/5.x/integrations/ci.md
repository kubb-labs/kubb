---
layout: doc
title: Publish Kubb Studio builds from CI
description: Run kubb studio build in GitHub Actions, GitLab CI, or any CI to publish an installable package of your generated code per pull request.
outline:
  - 2
  - 3
order: 2
navigation:
  title: CI builds
  icon: i-iconoir-git-merge
---

# Publish Kubb Studio builds from CI

`kubb studio build` packs your generated code as an installable npm package and uploads it to [Studio](/docs/5.x/integrations/studio). Run it on pull requests and their base branch, so each request has a build to compare with. To fail on stale committed code, use [`kubb generate --check`](/docs/5.x/how-to/recipes#check-generated-code-in-ci) instead.

## Prerequisites

- Kubb 5.38.0 or later, the first release with `kubb studio build`.
- `@kubb/build` as a devDependency at the same version as `kubb` (`npm i -D @kubb/build`). The [GitHub Action](/docs/5.x/reference/github-actions) installs it for you on Kubb 5.40.0 or later.
- Two Studio API keys from **Settings › Integrations**. A CI key builds the one project you pick, and the package takes that project's name.

| Key      | Store it as                                        | Used for                                 |
| -------- | -------------------------------------------------- | ---------------------------------------- |
| CI       | `KUBB_TOKEN`, a secret only trusted pipelines read | [Publishing builds](#publish-a-build)    |
| Registry | `KUBB_REGISTRY_TOKEN`, read by `.npmrc`            | [Installing a build](#install-the-build) |

[kubb-labs/action](/docs/5.x/integrations/github-actions#add-the-repository-in-studio) needs no CI key for a repository added in Studio, but a job calling `kubb studio build` directly does.

## Publish a build

Add a job that installs your dependencies and runs `kubb studio build` with the CI key in `KUBB_TOKEN`:

```shell [Terminal]
npm ci
KUBB_TOKEN=<ci-key> npx kubb studio build
```

Run the job on pull requests and on their base branch, such as `main`. The base branch build is what a pull request build is compared with. Skip the job when `KUBB_TOKEN` is not set, so forks and untrusted branches do not fail. A missing `KUBB_TOKEN` exits with code `2`.

Each run uploads one package to the project the CI key belongs to. [Supported providers](#supported-providers) links the setup for each CI, and [Build versions](#build-versions) says which version the build gets.

## Supported providers

| Provider                      | Runner identity | Base branch      | Setup                                                   |
| ----------------------------- | --------------- | ---------------- | ------------------------------------------------------- |
| GitHub Actions                | Detected        | Detected         | [GitHub Actions](/docs/5.x/integrations/github-actions) |
| GitLab CI                     | Detected        | Detected         | [GitLab CI](/docs/5.x/integrations/gitlab)              |
| Bitbucket Pipelines, CircleCI | Detected        | Pass `--base-id` | `kubb studio build` with `KUBB_TOKEN`                   |
| Other                         | Pass `--id`     | Pass `--base-id` | [Other providers](#other-ci-providers)                  |

### Other CI providers

Pass a stable `--id` on the base branch, and the same id as `--base-id` on pull request runs:

```shell [Terminal]
kubb studio build --id jenkins:api:main                              # on main
kubb studio build --id jenkins:api:pr-12 --base-id jenkins:api:main  # on a pull request
```

`kubb studio build --json | jq -r '.versionUrl // .url'` prints the build's tarball URL for another step. [CI runner identity](/docs/5.x/reference/commands/studio#ci-runner-identity) and [Build output](/docs/5.x/reference/commands/studio#build-output) list every field.

## Build versions

| Build                             | Version                                                                                                           |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Semver project                    | `version` in `package.json`, or a patch bump of the last release                                                  |
| Date-versioned project            | The next date version, ignoring `package.json`                                                                    |
| Pull request on GitHub Actions    | A preview prerelease, such as `1.0.29-pr.42.186` for build 186 of PR 42. Ignores `--bump` and `--package-version` |
| Merge request on another provider | A release. Kubb reads pull request numbers on GitHub Actions only.                                                |

A version that already exists fails the build, so raise it, or pass `--bump` or `--package-version` ([Build](/docs/5.x/reference/commands/studio#build)). A config [array](/docs/5.x/reference/configuration#multiple-configurations-array) packs every entry's output into one package.

## Review the build

The CI runner's editor in Studio shows its latest unexpired package, with line comments and HTML previews. Studio has no diff view for builds: the GitHub Action lists changed files in its comment, and `--json` reports them in `changes` and `branchChanges`.

> [!NOTE]
> A preview, which is a pull request build or a prerelease version, expires after seven days. A release build does not expire.

## Install the build

Studio serves builds as an npm registry. Add your scope and registry key to `.npmrc`, which pnpm and Yarn also read:

```ini [.npmrc]
@acme:registry=https://kubb.studio/packages/
//kubb.studio/:_authToken=${KUBB_REGISTRY_TOKEN}
```

Then install by name or dist-tag:

```shell [Terminal]
npm i @acme/api           # the latest release
npm i @acme/api@1.2.0     # one version
npm i @acme/api@preview   # the newest preview
```

A package without a scope installs by the URL the build result prints, such as `https://kubb.studio/packages/api/-/api-1.2.0.tgz`, or `https://kubb.studio/packages/api.tgz` for the latest release.

## Fix token and runner errors

| Error                                 | Cause                                  | Fix                                                                 |
| ------------------------------------- | -------------------------------------- | ------------------------------------------------------------------- |
| "Create a token for a project"        | The CI token names no project          | Create a token for the project and replace `KUBB_TOKEN`             |
| "This CI runner belongs to project …" | A CI runner stays in its first project | Use that project's token, pass another `--id`, or delete the runner |
