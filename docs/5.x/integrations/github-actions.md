---
layout: doc
title: Publish Kubb builds with GitHub Actions
description: Add kubb-labs/action to publish a Kubb Studio build on each pull request, then download each release build to publish it to npm or copy it to S3.
outline: [2, 3]
order: 3
navigation:
  title: GitHub Actions
  icon: i-simple-icons-githubactions
---

# Publish Kubb builds with GitHub Actions

[kubb-labs/action](https://github.com/kubb-labs/action) publishes a Studio build per pull request, comments the changed files, and downloads release builds. The [reference](/docs/5.x/reference/github-actions) lists its inputs and outputs.

> [!IMPORTANT]
> The action needs Kubb 5.38.0 or later, and installs the matching `@kubb/build` from 5.40.0. On older releases, add it as a devDependency.

## Build on pull requests

### Add the repository in Studio

No token is stored: each run swaps a GitHub ID token for a one-hour, repository-scoped key.

1. In Kubb Studio, open **Settings › Integrations › GitHub** and connect the repository's GitHub account.
2. Choose **Add repository**, pick it, and choose **Open pull request**.
3. Merge it to add `.github/workflows/kubb.yml`.
4. Without a `kubb.config.ts`, the first run opens `chore: initialize Kubb`. Merge it too.

### Add the workflow by hand

Add the repository in Studio, tie a project to it under **Projects › Edit**, then add:

```yaml [.github/workflows/kubb.yml]
on:
  pull_request:
    # `closed`, off by default, deletes the pull request's Studio runner.
    types: [opened, synchronize, reopened, closed]
  # List every branch pull requests target, to compare with its build.
  push:
    branches: [main, 'release/**']

permissions:
  contents: write
  pull-requests: write
  id-token: write

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: kubb-labs/action@v0
```

| Permission             | Lets the action                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pull-requests: write` | Post the build comment                                                                                                                                  |
| `id-token: write`      | Swap the ID token for a Studio key. Leave it out when you pass `token`.                                                                                 |
| `contents: write`      | Open the initialization pull request. Also turn on **Allow GitHub Actions to create and approve pull requests** under **Settings › Actions › General**. |

Fork pull requests get no secrets or ID token, so the action skips them.

Studio trusts one workflow file per repository, `.github/workflows/kubb.yml` by default. To rename it, choose **Change workflow** on the repository's row.

### Use a CI key instead

Without the repository in Studio, or when Studio cannot reach GitHub, store a [CI key](/docs/5.x/integrations/ci#prerequisites) as the secret `KUBB_TOKEN` and drop `id-token: write`:

```yaml
- uses: kubb-labs/action@v0
  with:
    token: ${{ secrets.KUBB_TOKEN }}
```

### Remove the token

1. Add the repository in Studio and tie a project to it. Its row shows **Uses KUBB_TOKEN**.
2. Add `id-token: write`, remove the `token` input, and merge. The next build shows **Connected**.
3. Choose **Pin workflow** on the row and enter the workflow path.
4. Delete the `KUBB_TOKEN` secret and revoke the key under **Settings › Integrations › CI**.

### Install dependencies

The action installs from the lockfile when `node_modules` is missing, unless `install: false` ([commands](/docs/5.x/reference/github-actions#dependency-install)).

> [!WARNING]
> Install scripts run as the action's user and get the job's `env:`, so keep secrets out of it. With `id-token: write`, any `run` step can request an ID token, so run untrusted install scripts through the action or in a job without it.

To cache the install, run these before the action:

```yaml
- uses: actions/setup-node@v5
  with: { node-version: 24, cache: npm }
- run: npm ci
```

#### Scan installs with Safe Chain

The action runs package managers from `PATH`, so a shim such as [Aikido Safe Chain](https://github.com/AikidoSec/safe-chain) checks what they install. It misses the pnpm or Yarn release corepack downloads, so install those with a setup step. Verify each manager's shim:

```yaml
- uses: pnpm/action-setup@v4
- run: |
    curl -fsSL https://github.com/AikidoSec/safe-chain/releases/download/1.5.20/install-safe-chain.sh -o /tmp/install-safe-chain.sh
    echo "0ad25efe15d1fa56105157a454d647223e78eb0c53d1f85e3d10afcd722e7bfd  /tmp/install-safe-chain.sh" | sha256sum -c -
    sh /tmp/install-safe-chain.sh --ci
- run: |
    npm safe-chain-verify | grep -F 'OK: Safe-chain works!'
    # Check npx is the shim first, or npx fetches a registry package.
    test "$(command -v npx)" = "$(dirname "$(command -v npm)")/npx"
    npx safe-chain-verify | grep -F 'OK: Safe-chain works!'
    pnpm safe-chain-verify | grep -F 'OK: Safe-chain works!'
- uses: kubb-labs/action@v0
```

## Download release builds

After each release, Studio can start the trusted workflow with the inputs `build-id`, `version`, and `package-name`. The action downloads that build and sets the `tarball` output to its path for the template steps below.

1. Declare the inputs, since GitHub refuses undeclared ones. Optional inputs keep manual runs working:

   ```yaml [.github/workflows/kubb.yml]
   on:
     workflow_dispatch:
       inputs:
         build-id: { required: false }
         version: { required: false }
         package-name: { required: false }
   ```

2. Give the action `id: kubb` and add a template below after it.
3. Merge it to the default branch.
4. In Studio, turn on **Send releases to GitHub** in the project's **Edit** dialog. A GitHub account owner must accept the App's **actions: write** permission.

::code-group

```yaml [npm]
# NPM_TOKEN holds an npm token with publish rights.
- if: inputs.build-id != ''
  uses: actions/setup-node@v5
  with: { node-version: 24, registry-url: https://registry.npmjs.org }
- if: inputs.build-id != ''
  run: npm publish "$TARBALL" --provenance --access public
  env:
    TARBALL: ${{ steps.kubb.outputs.tarball }}
    NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
```

```yaml [S3]
# AWS_ROLE_ARN trusts GitHub OIDC and can write to the bucket.
- if: inputs.build-id != ''
  uses: aws-actions/configure-aws-credentials@v5
  with: { role-to-assume: '${{ vars.AWS_ROLE_ARN }}', aws-region: eu-west-1 }
- if: inputs.build-id != ''
  run: aws s3 cp "$TARBALL" "s3://acme-packages/$(basename "$TARBALL")"
  env:
    TARBALL: ${{ steps.kubb.outputs.tarball }}
```

```yaml [Pull request]
- if: inputs.build-id != ''
  run: |
    rm -rf generated && mkdir generated
    tar -xzf "$TARBALL" -C generated --strip-components=1
    git switch -c "kubb/$VERSION" && git add generated
    git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
      commit -m "chore: update $PACKAGE to $VERSION"
    git push origin "kubb/$VERSION"
    gh pr create --title "chore: update $PACKAGE to $VERSION" --body "Kubb Studio build $BUILD_ID."
  env:
    TARBALL: ${{ steps.kubb.outputs.tarball }}
    GH_TOKEN: ${{ github.token }}
    VERSION: ${{ inputs.version }}
    PACKAGE: ${{ inputs.package-name }}
    BUILD_ID: ${{ inputs.build-id }}
```

::

> [!NOTE]
> The templates pass inputs through `env` so they cannot inject shell commands. The pull request template also needs **Allow GitHub Actions to create and approve pull requests**.
