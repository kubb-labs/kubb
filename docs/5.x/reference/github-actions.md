---
layout: doc
title: kubb-labs/action - GitHub Action reference
description: Reference for kubb-labs/action. Its inputs, outputs, run flow, the Kubb version it runs, and the snapshot comment it writes on pull requests.
outline: [2, 3]
order: 8
navigation:
  title: GitHub Actions
  icon: i-simple-icons-githubactions
---

# GitHub Actions

`kubb-labs/action@v0` publishes a Studio snapshot with `kubb studio snapshot`, then writes the result on the pull request. [Publish Kubb snapshots with GitHub Actions](/docs/5.x/integrations/github-actions) has the workflow and its permissions.

## Run flow

```mermaid
flowchart TD
  event[Workflow run] --> fork{Pull request from a fork?}
  fork -- yes --> skip[Skip: GitHub hides secrets from forks]
  fork -- no --> closed{Pull request closed?}
  closed -- yes --> release[Delete its CI runner]
  closed -- no --> cfg{Config file exists?}
  cfg -- no --> init[Open a kubb/init-* pull request, then stop]
  cfg -- yes --> deps{install input is true, Kubb in package.json, and no node_modules?}
  deps -- yes --> install[Install from the lockfile]
  deps -- no --> snap[kubb studio snapshot]:::core
  install --> snap
  snap --> outputs[Set the outputs]
  outputs --> comment[Write the pull request comment]
```

- Each pull request reuses one CI runner and one comment. Each branch push reuses one CI runner and writes no comment.
- When the snapshot fails, the comment shows the error and links the workflow run, and the step fails.

See [GitHub Action runs](#github-action-runs).

## Inputs

| Input               | Default                                | What it does                                                                                                                |
| ------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `token`             |                                        | Required. The organization CI API key. The action masks it in logs and passes it to the CLI as `KUBB_TOKEN`.                |
| `github-token`      | <code v-pre>${{ github.token }}</code> | Token that opens the init pull request and writes the comment.                                                              |
| `working-directory` | `.`                                    | Folder that holds the Kubb config and `package.json`.                                                                       |
| `config`            | `kubb.config.ts`                       | Config file path, relative to `working-directory`.                                                                          |
| `install`           | `true`                                 | Installs dependencies from the lockfile when `package.json` lists Kubb and `node_modules` is missing. `false` turns it off. |
| `package-name`      | `name` in `package.json`               | Package name of the snapshot.                                                                                               |
| `package-version`   | `version` in `package.json`            | Package version of the snapshot, such as <code v-pre>0.0.0-pr.${{ github.event.pull_request.number }}</code>.               |

## Outputs

| Output                                          | Value                                                                                                                |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `snapshot-id`                                   | The id Studio stores the snapshot under                                                                              |
| `package-name`                                  | The package name                                                                                                     |
| `package-version`                               | The package version                                                                                                  |
| `tarball-url`                                   | The URL of the package tarball                                                                                       |
| `integrity`                                     | The SHA-512 integrity of the tarball                                                                                 |
| `runner-url`                                    | The Studio URL of the CI runner that holds the snapshot                                                              |
| `editor-url`                                    | The read-only Studio editor for the output                                                                           |
| `files-added`, `files-changed`, `files-removed` | Generated files added, changed, and removed since the previous snapshot on the pull request. `0` when there is none. |

## Kubb version

The action runs `node_modules/.bin/kubb` from `working-directory`, or from the lockfile folder when a workspace hoists it, so the snapshot uses the project's Kubb version, which must be 5.6.2 or later. Without a local install, the action runs `npx` with `@kubb/cli@^5.30.1` and `@kubb/studio@^5.30.1`.

When the repository has no `tsdown`, the action puts a pinned tsdown on `PATH` for the snapshot.

## Dependency install

When `install` is `true` and `dependencies` or `devDependencies` in `package.json` in `working-directory`, or in the one next to the lockfile, lists `kubb` or an `@kubb/*` package and `node_modules` is missing, the action installs from the closest lockfile, up to the repository root. In a monorepo, that installs from the workspace root.

| Lockfile                                   | Command                                                                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `package-lock.json`, `npm-shrinkwrap.json` | `npm ci --no-audit --no-fund`                                                                                                               |
| `pnpm-lock.yaml`                           | `pnpm install --frozen-lockfile`                                                                                                            |
| `yarn.lock`                                | `yarn install --immutable` when `yarn.lock` has a `__metadata` entry, as Yarn 2 and later write, otherwise `yarn install --frozen-lockfile` |
| `bun.lock`, `bun.lockb`                    | `bun install --frozen-lockfile`                                                                                                             |

- When one folder holds several lockfiles, the action uses the one `packageManager` names.
- The action then runs the `kubb` the lockfile installed, also when a workspace hoists it to the root.
- pnpm, Yarn, and Bun come from `PATH`. When `packageManager` names pnpm or Yarn and it isn't on `PATH`, the action runs `corepack enable` for that manager, and its shim stays for later steps.
- Yarn 2 and later need `nodeLinker: node-modules`, because Kubb does not load plugins through Plug'n'Play.
- Install scripts don't get `INPUT_*` variables, such as `token` and `github-token`, or `ACTIONS_*` token and URL variables. They do get the rest of the step's environment, such as a `GITHUB_TOKEN` set in `env:`, and they run as the same user as the action. Install in an earlier step if you don't trust them, and keep secrets out of the job's `env:`.
- Package managers run by name from `PATH`, so shims such as [Aikido Safe Chain](https://github.com/AikidoSec/safe-chain) check the packages they install. The pnpm or Yarn release corepack downloads is not checked.
- When the install fails, the pull request comment shows the error, as for a failed snapshot.
- Without a lockfile, the step fails and asks you to commit one or install dependencies in an earlier step.

## Pull request comment

The comment shows the package name and version, an `npm i <tarball-url>` command, and the generated file changes against the base branch and since the previous snapshot.

> [!TIP]
> The base branch comparison needs a snapshot of the base branch. Run the workflow on pushes to that branch too.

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

| Section                             | Compares with                                                                             | Without a base                                        |
| ----------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Changes against the base branch     | The base branch's latest snapshot, from the `push` trigger. The heading links its commit. | Says to run the workflow on pushes to the base branch |
| Changes since the previous snapshot | The pull request's previous snapshot. The heading links its commit, or shows its date.    | Reports a first snapshot with its file count          |

The comment ends with links to download the package and open the editor, the expiry date, and the source commit.
