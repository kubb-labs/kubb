---
layout: doc
title: Publish Kubb Studio snapshots from CI
description: Run kubb studio snapshot in GitHub Actions, GitLab CI, or any CI to publish an installable package of your generated code per pull request.
outline:
  - 2
  - 3
order: 2
navigation:
  title: CI snapshots
  icon: i-iconoir-git-merge
---

# Publish Kubb Studio snapshots from CI

A snapshot is an installable npm package of your generated code. `kubb studio snapshot` builds it on the CI runner, uploads it to [Studio](/docs/5.x/integrations/studio), and exits.

Run it on pull or merge requests and on their base branch, so each request has a snapshot to compare with. To fail a pipeline when the committed code is out of date, use [`kubb generate --check`](/docs/5.x/how-to/recipes#check-generated-code-in-ci) instead.

```mermaid
flowchart LR
  pr[Pull request] --> job[CI job]
  job --> snap[kubb studio snapshot]:::core
  snap -->|package| studio[Kubb Studio]
  studio --> review[Review files]
  studio --> install[npm install]
```

## Prerequisites

- A working `kubb.config.ts` on Kubb 5.6.2 or later. See [Installation](/docs/5.x/introduction/installation).
- `tsdown`, which builds the snapshot's `dist` files. Add it with `npm i -D tsdown --legacy-peer-deps` (npm 10 needs the flag for tsdown's optional peers), or put it on `PATH` in CI with `npm i -g tsdown`. [kubb-labs/action](/docs/5.x/reference/github-actions#kubb-version) does that for you. Kubb 5.28.5 and earlier need the dev dependency.
- Two Studio API keys, created under **Settings › Developers › Tokens**:

| Key type | Store it as                                               | Used for                                       |
| -------- | --------------------------------------------------------- | ---------------------------------------------- |
| CI       | `KUBB_TOKEN`, in a secret only trusted pipelines can read | Publishing snapshots                           |
| Registry | `KUBB_REGISTRY_TOKEN`, which `.npmrc` reads               | [Installing a snapshot](#install-the-snapshot) |

On GitHub Actions, [kubb-labs/action](/docs/5.x/integrations/github-actions#add-the-repository-in-studio) needs no CI key for a repository you add in Studio: the action swaps the run's ID token for a key. A job that runs `kubb studio snapshot` itself still needs `KUBB_TOKEN`.

When the config exports an [array](/docs/5.x/reference/configuration#multiple-configurations-array), the snapshot packs every entry's output into one package.

## Supported providers

| Provider                      | Runner identity | Compares with the base branch | Setup                                                   |
| ----------------------------- | --------------- | ----------------------------- | ------------------------------------------------------- |
| GitHub Actions                | Detected        | Detected                      | [GitHub Actions](/docs/5.x/integrations/github-actions) |
| GitLab CI                     | Detected        | Detected                      | [GitLab CI](/docs/5.x/integrations/gitlab)              |
| Bitbucket Pipelines, CircleCI | Detected        | Pass `--base-id`              | Run `kubb studio snapshot` with `KUBB_TOKEN` set        |
| Other                         | Pass `--id`     | Pass `--base-id`              | [Other providers](#other-ci-providers)                  |

### Other CI providers

Pass a stable `--id` on the base branch, and the same id as `--base-id` on pull request runs:

```shell [Terminal]
kubb studio snapshot --id jenkins:api:main                              # on main
kubb studio snapshot --id jenkins:api:pr-12 --base-id jenkins:api:main  # on a pull request
```

To pass the tarball URL to another step, run `kubb studio snapshot --json | jq -r '.url'`. [CI runner identity](/docs/5.x/reference/commands/studio#ci-runner-identity) and [Snapshot output](/docs/5.x/reference/commands/studio#snapshot-output) list every field.

## Review the snapshot

Studio has no diff view for snapshots. The GitHub Action lists the changed files in its comment, and `--json` reports them in `changes` and `branchChanges` on any provider.

Open the CI runner's editor in Studio to read its latest unexpired package, comment on source lines, or preview generated HTML. Run the pipeline again to publish new output.

> [!NOTE]
> Snapshots expire after seven days. If the default branch can go a week without a push, schedule a run.

## Install the snapshot

Add the registry key to `.npmrc`, then run the install command from the snapshot result. pnpm and Yarn use the same URL and `.npmrc`.

```ini [.npmrc]
//kubb.studio/:_authToken=${KUBB_REGISTRY_TOKEN}
```

```shell [Terminal]
npm i https://kubb.studio/packages/<runner>/<package>.tgz
```

Yarn 1 also needs the registry for the package's scope, or the install fails with HTTP 403:

```ini [.npmrc]
@<scope>:registry=https://kubb.studio/
```
