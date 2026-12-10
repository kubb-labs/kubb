---
layout: doc
title: Publish Kubb builds with GitHub Actions
description: Add the kubb-labs/action workflow to publish a Kubb Studio build on each pull request, and to get each release build so you can publish it to npm, copy it to S3, or open a pull request.
order: 3
navigation:
  title: GitHub Actions
  icon: i-simple-icons-githubactions
---

# Publish Kubb builds with GitHub Actions

The [kubb-labs/action](https://github.com/kubb-labs/action) publishes a Studio build on each pull request. Its comment lists the generated files that changed against the base branch and the previous run. After each release, Studio can start the same workflow to [get the release build](#get-release-builds). It needs Kubb 5.6.2 or later. It needs no `KUBB_TOKEN` secret once you add the repository in Kubb Studio.

## Add the repository in Studio

Let Studio open the pull request that adds the workflow:

1. In Kubb Studio, open **Settings › Organization › Integrations › GitHub** and connect the GitHub account that owns the repository.
2. Choose **Add repository**, pick the repository, and choose **Open pull request**.
3. Merge the pull request. It adds `.github/workflows/kubb.yml`.
4. When the repository has no `kubb.config.ts`, the first run opens a second pull request, `chore: initialize Kubb`. Merge it too.

You create and store no token. Each run asks GitHub for an ID token and swaps it at Studio for a key that lives one hour and publishes for that repository only.

## Add the workflow by hand

To write the workflow yourself, still add the repository in Studio first: tie a project to it under **Projects › Edit**. Then add this workflow:

```yaml [.github/workflows/kubb.yml]
name: Kubb build

on:
  pull_request:
    # `closed` deletes the pull request's Studio runner. GitHub leaves it out by default.
    types: [opened, synchronize, reopened, closed]
  # Each pull request compares with a build of its base branch, so list every branch pull requests target.
  push:
    branches: [main, 'release/**']
  # Run it by hand to publish a release. Kubb Studio also starts it after each release with a build-id,
  # and the action then downloads that build instead of making one.
  workflow_dispatch:
    inputs:
      build-id:
        description: Kubb Studio build to download. Leave it empty to publish a release
        required: false
      version:
        description: Version of that build
        required: false
      package-name:
        description: Package name of that build
        required: false

permissions:
  contents: write
  pull-requests: write
  # Lets the run prove to Kubb Studio which repository it is, in place of a KUBB_TOKEN secret.
  id-token: write

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: kubb-labs/action@v0
```

> [!NOTE]
> GitHub gives workflows from fork pull requests neither secrets nor an ID token, so the action skips their build and logs why.

| Permission             | Lets the action                                                                                                                                                                               |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pull-requests: write` | Post and update the build comment.                                                                                                                                                            |
| `id-token: write`      | Ask GitHub for the ID token that Studio swaps for a one-hour key. Leave it out when you pass `token`.                                                                                         |
| `contents: write`      | Open an initialization pull request when the repository has no Kubb config. Also turn on **Allow GitHub Actions to create and approve pull requests** under **Settings › Actions › General**. |

## Trusted workflow

Studio trusts one workflow file per repository. The pull request from Studio pins `.github/workflows/kubb.yml`. A run from another workflow file is refused with a message that names the trusted file.

When you rename the workflow file, or run the action from another file, change the pin in Studio: on the **Repositories** tab of the GitHub page, choose **Change workflow** on the row of the repository.

## Get release builds

After each release build, Studio can start the trusted workflow on the default branch with the inputs `build-id`, `version`, and `package-name`. On that run `kubb-labs/action` downloads the build instead of making one, checks its SHA-512, and sets the `tarball` output to the path of the `.tgz` file. Your next steps decide where it goes.

1. Declare the three inputs on `workflow_dispatch`, as in [the workflow above](#add-the-workflow-by-hand). GitHub refuses a run with inputs the workflow does not declare. Keep them optional, so a run by hand still publishes a release.
2. Add the steps that use the build after `kubb-labs/action`, guarded by `if: inputs.build-id != ''`.
3. Merge the workflow to the default branch.
4. In Studio, open the project, choose **Edit**, turn on **Send releases to GitHub**, and save. An owner of the GitHub account must accept the App's **actions: write** permission.

The build page then shows where Studio sent the build and links the workflow file. Studio does not track the run: GitHub shows how it ends.

Give `kubb-labs/action` an `id`, such as `id: kubb`, and add one of these after it:

::code-group

```yaml [npm]
# Add an npm token with publish rights as the NPM_TOKEN Actions secret.
- if: inputs.build-id != ''
  uses: actions/setup-node@v5
  with:
    node-version: 24
    registry-url: https://registry.npmjs.org
- if: inputs.build-id != ''
  run: npm publish "$TARBALL" --provenance --access public
  env:
    TARBALL: ${{ steps.kubb.outputs.tarball }}
    NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
```

```yaml [S3]
# AWS_ROLE_ARN is an IAM role that trusts GitHub's OIDC provider and may write to the bucket.
- if: inputs.build-id != ''
  uses: aws-actions/configure-aws-credentials@v5
  with:
    role-to-assume: ${{ vars.AWS_ROLE_ARN }}
    aws-region: eu-west-1
- if: inputs.build-id != ''
  run: aws s3 cp "$TARBALL" "s3://acme-packages/$(basename "$TARBALL")"
  env:
    TARBALL: ${{ steps.kubb.outputs.tarball }}
```

```yaml [Pull request]
# Unpacks the build into generated/ and opens a pull request.
- if: inputs.build-id != ''
  run: |
    rm -rf generated
    mkdir generated
    tar -xzf "$TARBALL" -C generated --strip-components=1
    git switch -c "kubb/$VERSION"
    git add generated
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
> The steps pass inputs through `env`, not straight into `run`, so an input cannot inject shell commands. The pull request steps also need **Allow GitHub Actions to create and approve pull requests** under **Settings › Actions › General**.

## Use a CI key instead

Use a stored key when the repository is not added in Studio, or when Studio cannot reach GitHub, such as a self-hosted Studio without the GitHub App. Create a CI key as the [prerequisites](/docs/5.x/integrations/ci#prerequisites) describe, store it as the Actions secret `KUBB_TOKEN`, and pass it as `token`. The job then needs no `id-token: write`:

```yaml
- uses: kubb-labs/action@v0
  with:
    token: ${{ secrets.KUBB_TOKEN }}
```

## Remove the token

A repository that publishes with `KUBB_TOKEN` can drop it:

1. Add the repository in Studio: tie a project to it under **Projects › Edit**. Its row on the GitHub page shows **Uses KUBB_TOKEN**.
2. In the workflow, add `id-token: write` under `permissions` and remove the `token` input of `kubb-labs/action`.
3. Merge the change. After the next build the row shows **Connected**.
4. Choose **Pin workflow** on the row and enter the path of the workflow file.
5. Delete the `KUBB_TOKEN` secret on GitHub and revoke the key in Studio, under **Settings › Organization › Integrations › CI**.

The [GitHub Action reference](/docs/5.x/reference/github-actions) lists inputs, outputs such as `tarball-url` and `tarball`, and runtime behavior.

To install a build or read it in Studio, see [Review the build](/docs/5.x/integrations/ci#review-the-build) and [Install the build](/docs/5.x/integrations/ci#install-the-build).

## Dependencies

`kubb.config.ts` imports its plugins, so the action installs the project's dependencies before the build. It installs when `dependencies` or `devDependencies` in `package.json` lists Kubb and `node_modules` is missing. The [GitHub Action reference](/docs/5.x/reference/github-actions#dependency-install) lists the command for each lockfile.

If a step before the action installs dependencies, the action skips its own install. Set `install: false` to turn the install off.

> [!WARNING]
> Install scripts run as the same user as the action. The action keeps its inputs, such as `token`, and its runtime tokens out of their environment, but they get the rest, such as a `GITHUB_TOKEN` set in `env:`. Keep secrets out of the job's `env:`.
>
> An earlier install step does not protect the ID token. With `id-token: write` on the job, every `run` step can ask GitHub for an ID token and swap it for the repository's key. If you don't trust your dependencies' install scripts, let the action install, or install in a separate job without `id-token: write`.

To install with a cache, which makes runs faster, add the steps before the action. This example uses npm. For pnpm, Yarn, or Bun, use that manager's setup step and install command:

```yaml
- uses: actions/checkout@v5
- uses: actions/setup-node@v5
  with:
    node-version: 24
    cache: npm
- run: npm ci
- uses: kubb-labs/action@v0
```

### Supply-chain protection

The action runs `npm`, `npx`, `pnpm`, `yarn`, and `bun` by name from `PATH`, so a scanner that shims them, such as [Aikido Safe Chain](https://github.com/AikidoSec/safe-chain), checks the packages they install. The pnpm or Yarn release that corepack downloads is not checked. To check it too, install pnpm or Yarn with a setup step instead.

Install Safe Chain in a step before the action, then verify the shim of each package manager the action runs: npm, npx for the fallback when there is no local `kubb`, and the one your lockfile uses. Safe Chain shims each manager separately, so a working npm shim does not mean the pnpm one works. With pnpm or Yarn, install it with a setup step before this check.

```yaml
- uses: actions/checkout@v5
- uses: pnpm/action-setup@v4
- name: Install Safe Chain
  run: |
    curl -fsSL https://github.com/AikidoSec/safe-chain/releases/download/1.5.20/install-safe-chain.sh -o /tmp/install-safe-chain.sh
    echo "0ad25efe15d1fa56105157a454d647223e78eb0c53d1f85e3d10afcd722e7bfd  /tmp/install-safe-chain.sh" | sha256sum -c -
    sh /tmp/install-safe-chain.sh --ci
- name: Verify Safe Chain
  # Each line fails unless that manager's shim reports success. Keep npm, and add the manager your
  # lockfile uses, such as pnpm.
  run: |
    npm safe-chain-verify | grep -F 'OK: Safe-chain works!'
    # Check that npx is the shim before running it, or npx would fetch a registry package.
    test "$(command -v npx)" = "$(dirname "$(command -v npm)")/npx"
    npx safe-chain-verify | grep -F 'OK: Safe-chain works!'
    pnpm safe-chain-verify | grep -F 'OK: Safe-chain works!'
- uses: kubb-labs/action@v0
```
