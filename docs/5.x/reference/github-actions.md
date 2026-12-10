---
layout: doc
title: kubb-labs/action - GitHub Action reference
description: Reference for kubb-labs/action. Its build and download runs, inputs, outputs, the Kubb version it runs, and the build comment it writes on pull requests.
outline: [2, 3]
order: 8
navigation:
  title: GitHub Actions
  icon: i-simple-icons-githubactions
---

# GitHub Actions

`kubb-labs/action@v0` publishes a Studio build with `kubb studio build` and comments on the pull request, or, in a `workflow_dispatch` run with a `build-id` input, downloads that release build. [Publish Kubb builds with GitHub Actions](/docs/5.x/integrations/github-actions) has the workflow and permissions.

## Build

1. Skip a pull request from a fork, because GitHub hides secrets from forks.
2. On a closed pull request, delete its CI runner and stop. If that fails, the action logs a warning, and Studio's idle cleanup removes the runner later.
3. Without a config file, open a `kubb/init-*` pull request and stop, unless one is already open.
4. [Install dependencies](#dependency-install) when needed.
5. Run `kubb studio build`, set the outputs, and write the [pull request comment](#pull-request-comment).

A pull request reuses one CI runner and one comment, and a branch push one runner and no comment. A failed build fails the step, and its comment shows the error and links the run.

### Inputs

| Input               | Default                                | What it does                                                                                                                                                                                                                                        |
| ------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `token`             |                                        | Optional organization CI API key. Without it, the job needs `id-token: write`, and the action swaps a GitHub ID token for a one-hour key at Studio. Either key is masked in logs and passed to the CLI as `KUBB_TOKEN`.                             |
| `github-token`      | <code v-pre>${{ github.token }}</code> | Opens the init pull request and writes the comment                                                                                                                                                                                                  |
| `working-directory` | `.`                                    | Folder with the Kubb config and `package.json`                                                                                                                                                                                                      |
| `config`            | `kubb.config.ts`                       | Config path, relative to `working-directory`                                                                                                                                                                                                        |
| `install`           | `true`                                 | Runs the [dependency install](#dependency-install). `false` turns it off.                                                                                                                                                                           |
| `package-version`   |                                        | Exact build version, new and higher than the last release. Otherwise `bump`, then `version` in `package.json`, then a patch bump of the last release, or `1.0.0`. Pull request builds ignore both and get a prerelease, such as `1.0.29-pr.42.186`. |
| `bump`              |                                        | `patch`, `minor`, or `major`. Refused with date versions.                                                                                                                                                                                           |

### Outputs

| Output                                          | Value                                                                              |
| ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| `build-id`                                      | The id Studio stores the build under                                               |
| `package-name`, `package-version`               | The package name, from the project, and version                                    |
| `tarball-url`                                   | Installs the latest release, or this version on a pull request preview             |
| `tarball-version-url`                           | Installs this version. Needs Kubb 5.41.0 or later.                                 |
| `integrity`                                     | The SHA-512 integrity of the tarball                                               |
| `runner-url`, `editor-url`                      | The Studio CI runner that holds the build, and the read-only editor for the output |
| `files-added`, `files-changed`, `files-removed` | Generated file counts since the previous build on the pull request, or `0`         |

### Kubb version

The build needs Kubb 5.38.0 or later. The action runs `node_modules/.bin/kubb` from `working-directory`, or from the lockfile folder when a workspace hoists it. Without a local install, it runs `npx` with `@kubb/cli@^5.38.0`, `@kubb/studio@^5.38.0`, and `@kubb/build@^5.38.0`.

With a local Kubb but no `@kubb/build`, the action installs the matching one into a temporary folder and passes it as `KUBB_BUILD_PATH`, which Kubb 5.40.0 and later read. When that fails, such as behind a registry guard with a minimum package age, add `@kubb/build` as a devDependency.

### Dependency install

The action installs from the closest lockfile, up to the repository root, when `node_modules` is missing and `kubb` or an `@kubb/*` package is a dependency in the `package.json` of `working-directory` or next to the lockfile.

| Lockfile                                   | Command                                       |
| ------------------------------------------ | --------------------------------------------- |
| `package-lock.json`, `npm-shrinkwrap.json` | `npm ci --no-audit --no-fund`                 |
| `pnpm-lock.yaml`                           | `pnpm install --frozen-lockfile`              |
| `yarn.lock` with a `__metadata` entry      | `yarn install --immutable` (Yarn 2 and later) |
| `yarn.lock` without one                    | `yarn install --frozen-lockfile` (Yarn 1)     |
| `bun.lock`, `bun.lockb`                    | `bun install --frozen-lockfile`               |

- With several lockfiles in a folder, `packageManager` picks one. Afterward, the action runs the `kubb` the lockfile pins.
- Package managers run from `PATH`, so a shim such as Safe Chain [checks installs](/docs/5.x/integrations/github-actions#scan-installs-with-safe-chain). When `packageManager` names a missing pnpm or Yarn, the action runs `corepack enable`, which stays for later steps. Safe Chain does not check the release corepack downloads.
- Yarn 2 and later need `nodeLinker: node-modules`, because Kubb does not load plugins through Plug'n'Play.
- A failed install shows in the pull request comment. Without a lockfile, the step fails and asks you to commit one or install in an earlier step.

> [!WARNING]
> Install scripts run as the same user as the action. The action strips `INPUT_*` variables, such as `token` and `github-token`, and the `ACTIONS_*` token and URL variables, but the rest of the step's environment, such as a `GITHUB_TOKEN` in `env:`, still reaches them. Keep secrets out of the job's `env:`, or install in an earlier step when the scripts are not trusted.

### Pull request comment

The comment shows the package name and version, install commands, download and editor links, the expiry date, and the source commit. A release gets two `npm i` commands, with `tarball-version-url` and `tarball-url`. A preview, or a build without a version, gets one.

Two sections compare the generated files, each listing up to 50 files:

- Changes against the base branch use the base branch's latest build from the `push` trigger and link its commit.
- Changes since the previous build use the pull request's previous build and link its commit or show its date. A first build reports its file count.

> [!TIP]
> The base branch comparison needs a build of the base branch, so run the workflow on pushes to that branch too.

## Download

With **Send releases to GitHub** on, Studio starts a download run after each release, which builds nothing and writes no comment. [Download release builds](/docs/5.x/integrations/github-actions#download-release-builds) has the setup.

The action gets its key as a build run does, downloads `GET /v1/builds/{build-id}/package`, and checks its SHA-512 against the integrity Studio sends. It writes the file to `RUNNER_TEMP` with its `npm pack` name, such as `acme-api-1.2.0.tgz` for `@acme/api` at `1.2.0`.

### Inputs

Studio sends these as `workflow_dispatch` inputs, which the workflow must declare.

| Input          | Holds                                        |
| -------------- | -------------------------------------------- |
| `build-id`     | The build to download. Empty runs a build.   |
| `version`      | The build's version, for your own steps      |
| `package-name` | The build's package name, for your own steps |

### Outputs

| Output                                                     | Value                             |
| ---------------------------------------------------------- | --------------------------------- |
| `tarball`                                                  | The path of the downloaded `.tgz` |
| `build-id`, `package-name`, `package-version`, `integrity` | The same values as on a build run |

### Failures

The step fails when:

1. `build-id` is invalid.
2. Studio refuses the download, such as for another repository's build.
3. The package name, version, or integrity is missing or invalid.
4. The SHA-512 does not match.

## Environment variables

`KUBB_STUDIO_URL` sets the Studio URL for a self-hosted deployment. Default: `https://kubb.studio`.
