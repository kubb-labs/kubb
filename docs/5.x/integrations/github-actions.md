---
layout: doc
title: Publish Kubb snapshots with GitHub Actions
description: Add the kubb-labs/action workflow to publish a Kubb Studio snapshot on each pull request and compare generated files with the base branch and the previous run.
order: 3
navigation:
  title: GitHub Actions
  icon: i-simple-icons-githubactions
---

# Publish Kubb snapshots with GitHub Actions

The [kubb-labs/action](https://github.com/kubb-labs/action) publishes a Studio snapshot on each pull request. Its comment lists the generated files that changed against the base branch and the previous run. It needs the [prerequisites](/docs/5.x/integrations/ci#prerequisites): Kubb 5.6.2 or later and a CI key stored as `KUBB_TOKEN`.

## Add the workflow

Store `KUBB_TOKEN` as an Actions repository secret, then add this workflow:

```yaml [.github/workflows/kubb.yml]
name: Kubb snapshot

on:
  pull_request:
    # `closed` deletes the pull request's Studio runner. GitHub leaves it out by default.
    types: [opened, synchronize, reopened, closed]
  # Each pull request compares with a snapshot of its base branch, so list every branch pull requests target.
  push:
    branches: [main, 'release/**']

permissions:
  contents: write
  pull-requests: write

jobs:
  snapshot:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: kubb-labs/action@v0
        with:
          token: ${{ secrets.KUBB_TOKEN }}
```

> [!NOTE]
> GitHub gives no secrets to workflows from fork pull requests, so the action skips their snapshot and logs why.

| Permission             | Lets the action                                                                                                                                                                               |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pull-requests: write` | Post and update the snapshot comment.                                                                                                                                                         |
| `contents: write`      | Open an initialization pull request when the repository has no Kubb config. Also turn on **Allow GitHub Actions to create and approve pull requests** under **Settings › Actions › General**. |

## Dependencies

The action installs the project's dependencies when `dependencies` or `devDependencies` in `package.json` lists Kubb and `node_modules` is missing, so `kubb.config.ts` can import its plugins. It installs from the lockfile, such as `npm ci --no-audit --no-fund` for `package-lock.json` or `pnpm install --frozen-lockfile` for `pnpm-lock.yaml`. If a step before the action installs them, the action skips the install. Set `install: false` to turn it off. Install scripts don't get the action's inputs, such as `token`, or its runtime tokens. They do get the rest of the step's environment, such as a `GITHUB_TOKEN` set in `env:`, and they run as the same user as the action. Install in an earlier step if you don't trust them, and keep secrets out of the job's `env:`.

To install with a cache, which makes runs faster, add the steps before the action. This example is for npm. With pnpm, Yarn, or Bun, use that manager's setup step and install command instead:

```yaml
- uses: actions/checkout@v5
- uses: actions/setup-node@v5
  with:
    node-version: 24
    cache: npm
- run: npm ci
- uses: kubb-labs/action@v0
  with:
    token: ${{ secrets.KUBB_TOKEN }}
```

### Supply-chain protection

The action runs `npm`, `npx`, `pnpm`, `yarn`, and `bun` by name from `PATH`, so a scanner that shims them, such as [Aikido Safe Chain](https://github.com/AikidoSec/safe-chain), checks the packages they install. The pnpm or Yarn release that corepack downloads is not checked. Install Safe Chain in a step before the action, then verify it:

```yaml
- uses: actions/checkout@v5
- name: Install Safe Chain
  run: |
    curl -fsSL https://github.com/AikidoSec/safe-chain/releases/download/1.5.20/install-safe-chain.sh -o /tmp/install-safe-chain.sh
    echo "0ad25efe15d1fa56105157a454d647223e78eb0c53d1f85e3d10afcd722e7bfd  /tmp/install-safe-chain.sh" | sha256sum -c -
    sh /tmp/install-safe-chain.sh --ci
- name: Verify Safe Chain
  # Fails when the shims are not active, so the action never installs unchecked.
  run: npm safe-chain-verify
- uses: kubb-labs/action@v0
  with:
    token: ${{ secrets.KUBB_TOKEN }}
```

The [GitHub Action reference](/docs/5.x/reference/github-actions) lists inputs, outputs such as `tarball-url`, and runtime behavior.

To install a snapshot or read it in Studio, see [Review the snapshot](/docs/5.x/integrations/ci#review-the-snapshot) and [Install the snapshot](/docs/5.x/integrations/ci#install-the-snapshot).
