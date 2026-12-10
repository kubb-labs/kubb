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

- A working `kubb.config.ts` on Kubb 5.38.0 or later, the first release with `kubb studio build`. See [Installation](/docs/5.x/introduction/installation).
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

On GitHub Actions, a pull request build is a preview, not a release. It ignores `--bump` and `--package-version`, and gets a prerelease of the next release, such as `1.0.29-pr.42.186` for build 186 of pull request 42. Kubb reads the pull request number on GitHub Actions only, so a merge request build on GitLab CI or another provider is a release.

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
> A preview, which is a pull request build or a prerelease version, expires after seven days. A release build does not expire.

## Where builds go

A build goes to one of two places:

- **Kubb Studio**, the default. Studio stores the package, and you [install it from Studio](#install-the-build). On GitHub, Studio can also send each release to your workflow, so you [publish it yourself](/docs/5.x/integrations/github-actions#download-release-builds).
- **Your own registry or bucket**, with `--publish`. Your command pushes the package to npm, S3, or Google Cloud Storage with your own credentials, and Studio records only [where it went](#publish-to-your-own-registry).

## Install the build

Studio serves builds as an npm registry. Add the registry for your package's scope and the registry key to `.npmrc`:

```ini [.npmrc]
@acme:registry=https://kubb.studio/packages/
//kubb.studio/:_authToken=${KUBB_REGISTRY_TOKEN}
```

Then install by name. `latest` is the newest release, and `preview` is the newest pull request preview:

```shell [Terminal]
npm i @acme/api           # the latest release
npm i @acme/api@1.2.0     # one version
npm i @acme/api@preview   # the newest preview
```

pnpm and Yarn read the same `.npmrc`. Open `https://kubb.studio/packages/@acme/api` in a browser to see every version and its install command.

A package without a scope installs by URL instead. The build result prints these commands:

```shell [Terminal]
npm i https://kubb.studio/packages/api/-/api-1.2.0.tgz  # one version
npm i https://kubb.studio/packages/api.tgz              # the latest release
```

## Publish to your own registry

To keep builds in your own npm registry, S3 bucket, or Google Cloud Storage bucket, pass the command that publishes the build to `--publish`. Studio then never receives the package or your credentials. It reserves the version and records where the build went.

```shell [Terminal]
kubb studio build \
  --publish 'npm publish "$KUBB_TARBALL"' \
  --published-url 'https://www.npmjs.com/package/{name}/v/{version}'
```

Keep the single quotes, so your shell leaves `$KUBB_TARBALL` for the command. The command runs in `/bin/sh`, or in `cmd.exe` on Windows, where you write `%KUBB_TARBALL%`. Set up the registry's credentials, such as an `.npmrc`, in an earlier step. The command gets these variables:

| Variable               | Value                             |
| ---------------------- | --------------------------------- |
| `KUBB_TARBALL`         | Path of the packed `.tgz`         |
| `KUBB_PACKAGE_NAME`    | Package name, such as `@acme/api` |
| `KUBB_PACKAGE_VERSION` | The version Studio reserved       |
| `KUBB_INTEGRITY`       | The tarball's `sha512-` integrity |

For a bucket, copy the file instead:

::code-group

```shell [S3]
kubb studio build \
  --publish 'aws s3 cp "$KUBB_TARBALL" "s3://acme-builds/$KUBB_PACKAGE_VERSION.tgz"' \
  --published-url 's3://acme-builds/{version}.tgz'
```

```shell [Google Cloud Storage]
kubb studio build \
  --publish 'gcloud storage cp "$KUBB_TARBALL" "gs://acme-builds/$KUBB_PACKAGE_VERSION.tgz"' \
  --published-url 'gs://acme-builds/{version}.tgz'
```

::

When the command fails, `build` fails, and Studio frees the version after 15 minutes. A build published this way installs from your registry, not from Studio.
