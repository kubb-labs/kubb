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

A build is an installable npm package of your generated code. `kubb studio build` creates it on the CI runner, uploads it to [Studio](/docs/5.x/integrations/studio), and exits.

Run it on pull or merge requests and on their base branch, so each request has a build to compare with. To fail a pipeline when the committed code is out of date, use [`kubb generate --check`](/docs/5.x/how-to/recipes#check-generated-code-in-ci) instead.

```mermaid
flowchart LR
  pr[Pull request] --> job[CI job]
  job --> build[kubb studio build]:::core
  build -->|package| studio[Kubb Studio]
  studio --> review[Review files]
  studio --> install[npm install]
```

## Prerequisites

- A working `kubb.config.ts` on Kubb 5.6.2 or later. See [Installation](/docs/5.x/introduction/installation).
- `@kubb/build` as a devDependency, at the same version as `kubb`. Add it with `npm i -D @kubb/build`. The [GitHub Action](/docs/5.x/reference/github-actions) installs it for you on Kubb 5.40.0 or later.
- Two Studio API keys, created under **Settings › Integrations**. A CI token builds one project, which you pick when you create it. Studio names the build's package after that project.

| Key type | Store it as                                               | Used for                                 |
| -------- | --------------------------------------------------------- | ---------------------------------------- |
| CI       | `KUBB_TOKEN`, in a secret only trusted pipelines can read | Publishing the project's builds          |
| Registry | `KUBB_REGISTRY_TOKEN`, which `.npmrc` reads               | [Installing a build](#install-the-build) |

On GitHub Actions, [kubb-labs/action](/docs/5.x/integrations/github-actions#add-the-repository-in-studio) needs no CI key for a repository you add in Studio: the action swaps the run's ID token for a key, and the build goes to the project of that repository. A job that runs `kubb studio build` itself still needs `KUBB_TOKEN`.

> [!WARNING]
> Studio refuses a CI token that names no project with "Create a token for a project". Create one for the project and replace `KUBB_TOKEN`.

A CI runner stays in the project it first built. A token for another project that sends the same identity fails with "This CI runner belongs to project …". Use a token for that project, pass another `--id`, or delete the runner in Studio.

In a project with semver versions, the build's version comes from `version` in `package.json`, or a patch bump of the last release when it has none. A project with date versions ignores `package.json` and gets the next date version. A version that already exists fails the build, so raise it, or pass `--bump` or `--package-version`. See [Build](/docs/5.x/reference/commands/studio#build).

When the config exports an [array](/docs/5.x/reference/configuration#multiple-configurations-array), the build packs every entry's output into one package.

## Supported providers

| Provider                      | Runner identity | Compares with the base branch | Setup                                                   |
| ----------------------------- | --------------- | ----------------------------- | ------------------------------------------------------- |
| GitHub Actions                | Detected        | Detected                      | [GitHub Actions](/docs/5.x/integrations/github-actions) |
| GitLab CI                     | Detected        | Detected                      | [GitLab CI](/docs/5.x/integrations/gitlab)              |
| Bitbucket Pipelines, CircleCI | Detected        | Pass `--base-id`              | Run `kubb studio build` with `KUBB_TOKEN` set           |
| Other                         | Pass `--id`     | Pass `--base-id`              | [Other providers](#other-ci-providers)                  |

### Other CI providers

Pass a stable `--id` on the base branch, and the same id as `--base-id` on pull request runs:

```shell [Terminal]
kubb studio build --id jenkins:api:main                              # on main
kubb studio build --id jenkins:api:pr-12 --base-id jenkins:api:main  # on a pull request
```

To pass the tarball URL of the build's version to another step, run `kubb studio build --json | jq -r '.versionUrl // .url'`. `.url` installs the latest release of the package, or the version itself on a pull request preview. [CI runner identity](/docs/5.x/reference/commands/studio#ci-runner-identity) and [Build output](/docs/5.x/reference/commands/studio#build-output) list every field.

## Review the build

Studio has no diff view for builds. The GitHub Action lists the changed files in its comment, and `--json` reports them in `changes` and `branchChanges` on any provider.

Open the CI runner's editor in Studio to read its latest unexpired package, comment on source lines, or preview generated HTML. Run the pipeline again to publish new output.

> [!NOTE]
> Builds expire after seven days. If the default branch can go a week without a push, schedule a run.

## Install the build

Add the registry key to `.npmrc`, then run an install command from the build result. A release prints one command for its version and one for the latest release of the package. A pull request preview, or a build without a name or a version, prints one command. pnpm and Yarn use the same URLs and `.npmrc`.

The latest URL serves the newest release of that package name in your organization. It never serves a pull request preview, so install a preview by its version URL. Use the version URL to install one fixed build.

```ini [.npmrc]
//kubb.studio/:_authToken=${KUBB_REGISTRY_TOKEN}
```

```shell [Terminal]
# One version, such as @acme/api at 1.2.0
npm i https://kubb.studio/packages/@acme/api/-/api-1.2.0.tgz

# The latest release
npm i https://kubb.studio/packages/@acme/api.tgz
```

Yarn 1 also needs the registry for the package's scope, or the install fails with HTTP 403:

```ini [.npmrc]
@<scope>:registry=https://kubb.studio/
```
