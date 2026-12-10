---
layout: doc
title: kubb-labs/action - GitHub Action reference
description: Reference for kubb-labs/action. Its inputs, outputs, run flow, release build downloads, the Kubb version it runs, and the build comment it writes on pull requests.
outline: [2, 3]
order: 8
navigation:
  title: GitHub Actions
  icon: i-simple-icons-githubactions
---

# GitHub Actions

`kubb-labs/action@v0` publishes a Studio build with `kubb studio build`, then writes the result on the pull request. On a run Studio starts with a `build-id`, it downloads that release build instead. [Publish Kubb builds with GitHub Actions](/docs/5.x/integrations/github-actions) has the workflow and its permissions.

## Run flow

```mermaid
flowchart TD
  event[Workflow run] --> sent{workflow_dispatch with a build-id input?}
  sent -- yes --> download[Download the release build from Studio]
  download --> saved[Set the outputs, including tarball]
  sent -- no --> fork{Pull request from a fork?}
  fork -- yes --> skip[Skip: GitHub hides secrets from forks]
  fork -- no --> closed{Pull request closed?}
  closed -- yes --> release[Delete its CI runner]
  closed -- no --> cfg{Config file exists?}
  cfg -- no --> init[Open a kubb/init-* pull request, then stop]
  cfg -- yes --> deps{install input is true, Kubb in package.json, and no node_modules?}
  deps -- yes --> install[Install from the lockfile]
  deps -- no --> build[kubb studio build]:::core
  install --> build
  build --> outputs[Set the outputs]
  outputs --> comment[Write the pull request comment]
```

- Each pull request reuses one CI runner and one comment. Each branch push reuses one CI runner and writes no comment.
- When the build fails, the comment shows the error and links the workflow run, and the step fails.
- A run with a `build-id` input builds nothing and writes no comment. See [Release builds](#release-builds).

See [GitHub Action runs](#github-action-runs).

## Inputs

| Input               | Default                                | What it does                                                                                                                                                                                                                      |
| ------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `token`             |                                        | Optional. An organization CI API key. Without it, the job needs `id-token: write`: the action swaps a GitHub ID token for a one-hour key at Studio. The action masks either key in logs and passes it to the CLI as `KUBB_TOKEN`. |
| `github-token`      | <code v-pre>${{ github.token }}</code> | Token that opens the init pull request and writes the comment.                                                                                                                                                                    |
| `working-directory` | `.`                                    | Folder that holds the Kubb config and `package.json`.                                                                                                                                                                             |
| `config`            | `kubb.config.ts`                       | Config file path, relative to `working-directory`.                                                                                                                                                                                |
| `install`           | `true`                                 | Installs dependencies from the lockfile when `package.json` lists Kubb and `node_modules` is missing. `false` turns it off.                                                                                                       |
| `package-version`   | `version` in `package.json`            | Exact version of the build. It must be new and higher than the last release. A pull request build gets a prerelease such as `1.0.29-pr.42.186` instead.                                                                           |
| `bump`              |                                        | `patch`, `minor`, or `major`, when `package-version` is not set. Refused in a project with date versions.                                                                                                                         |

## Outputs

| Output                                          | Value                                                                                                             |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `build-id`                                      | The id Studio stores the build under                                                                              |
| `package-name`                                  | The package name, which Studio takes from the project                                                             |
| `package-version`                               | The package version                                                                                               |
| `tarball-url`                                   | The URL of the package tarball. Unset on a run that downloads a release build                                     |
| `tarball`                                       | The path of the downloaded `.tgz` file, on a run that downloads a release build                                   |
| `integrity`                                     | The SHA-512 integrity of the tarball                                                                              |
| `runner-url`                                    | The Studio URL of the CI runner that holds the build                                                              |
| `editor-url`                                    | The read-only Studio editor for the output                                                                        |
| `files-added`, `files-changed`, `files-removed` | Generated files added, changed, and removed since the previous build on the pull request. `0` when there is none. |

A run that downloads a release build sets only `build-id`, `tarball`, `package-name`, `package-version`, and `integrity`.

## Release builds

When the workflow runs on `workflow_dispatch` with a non-empty `build-id` input, the action downloads that build instead of making one. Studio starts such a run after each release when the project has **Send releases to GitHub** on. [Get release builds](/docs/5.x/integrations/github-actions#get-release-builds) has the setup and step templates.

- The action gets its key as on any run: from `token`, or by swapping a GitHub ID token at Studio.
- It downloads the package from `GET /v1/builds/{build-id}/package` and writes it to `RUNNER_TEMP` under the name `npm pack` gives it: `@acme/api` at `1.2.0` becomes `acme-api-1.2.0.tgz`.
- It checks the SHA-512 of the file against the integrity Studio sends.

The step fails when:

- `build-id` is not a valid build id.
- Studio refuses the download, such as for a build of another repository.
- Studio sends no package name, version, or integrity, or an invalid name or version.
- The SHA-512 of the file does not match.

## Kubb version

The action runs `node_modules/.bin/kubb` from `working-directory`, or from the lockfile folder when a workspace hoists it. The build then uses the project's Kubb version, which must be 5.6.2 or later. Without a local install, the action runs `npx` with `@kubb/cli@^5.38.0`, `@kubb/studio@^5.38.0`, and `@kubb/build@^5.38.0`. When the project's Kubb is 5.40.0 or later and the project has no `@kubb/build`, the action installs the `@kubb/build` that matches its Kubb version into a temporary folder and passes it as `KUBB_BUILD_PATH`.

## Dependency install

When `install` is `true`, the action installs dependencies from the closest lockfile, up to the repository root. It installs only when both are true:

- `dependencies` or `devDependencies` lists `kubb` or an `@kubb/*` package, in the `package.json` of `working-directory` or the one next to the lockfile.
- `node_modules` is missing.

| Lockfile                                   | Command                                       |
| ------------------------------------------ | --------------------------------------------- |
| `package-lock.json`, `npm-shrinkwrap.json` | `npm ci --no-audit --no-fund`                 |
| `pnpm-lock.yaml`                           | `pnpm install --frozen-lockfile`              |
| `yarn.lock` with a `__metadata` entry      | `yarn install --immutable` (Yarn 2 and later) |
| `yarn.lock` without one                    | `yarn install --frozen-lockfile` (Yarn 1)     |
| `bun.lock`, `bun.lockb`                    | `bun install --frozen-lockfile`               |

- When a folder holds several lockfiles, the action picks the one for the manager that `packageManager` names.
- After the install, the action runs the `kubb` the lockfile pins, including one a workspace hoists to its root.
- pnpm, Yarn, and Bun come from `PATH`. When `packageManager` names pnpm or Yarn and it isn't on `PATH`, the action runs `corepack enable` for that manager. The shim stays for later steps.
- Yarn 2 and later need `nodeLinker: node-modules`, because Kubb does not load plugins through Plug'n'Play.
- Package managers run by name from `PATH`, so shims such as [Aikido Safe Chain](https://github.com/AikidoSec/safe-chain) check the packages they install. The pnpm or Yarn release that corepack downloads is not checked.
- When the install fails, the pull request comment shows the error, as it does for a failed build.
- Without a lockfile, the step fails with a message to commit one or to install dependencies in an earlier step.

> [!WARNING]
> Install scripts run as the same user as the action. The action removes `INPUT_*` variables, such as `token` and `github-token`, and the `ACTIONS_*` token and URL variables from their environment. The rest of the step's environment, such as a `GITHUB_TOKEN` set in `env:`, still reaches them. Keep secrets out of the job's `env:`, or install in an earlier step when the install scripts are not trusted.

## Pull request comment

The comment shows the package name and version, an `npm i <tarball-url>` command, and the generated file changes against the base branch and since the previous build.

> [!TIP]
> The base branch comparison needs a build of the base branch. Run the workflow on pushes to that branch too.

See [Pull request comment details](#pull-request-comment-details).

## Environment variables

| Variable          | Default               | What it does                            |
| ----------------- | --------------------- | --------------------------------------- |
| `KUBB_STUDIO_URL` | `https://kubb.studio` | Studio URL for a self-hosted deployment |

## Less common cases {#less-common-cases}

### GitHub Action runs {#github-action-runs}

These cases apply when the action runs on a pull request.

- Deleting a closed pull request's runner is best effort. When it fails, the action logs a warning, and Studio's idle cleanup removes the runner later.
- When a `kubb/init-*` pull request is already open, the action stops without opening another.

#### Pull request comment details

Two sections compare the generated files, each with a collapsed list of up to 50 files:

| Section                          | Compares with                                                                          | Without a base                                        |
| -------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Changes against the base branch  | The base branch's latest build, from the `push` trigger. The heading links its commit. | Says to run the workflow on pushes to the base branch |
| Changes since the previous build | The pull request's previous build. The heading links its commit, or shows its date.    | Reports a first build with its file count             |

The comment ends with links to download the package and open the editor, the expiry date, and the source commit.
